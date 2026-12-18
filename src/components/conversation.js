import { asset, element } from '../api/dom.js';
import { preloadImage } from '../api/image-preloader.js';
import { createTokenPacer, getTypingDelay } from '../api/typing-speed.js';
import { renderAnswerBlocks } from './answers.js';
import { createFollowUpSuggestions } from './follow-up-suggestions.js';
import { createRoutingExplanationTrigger } from './routing-explanation.js';
import { site } from '../data/site.js';

const TEXT_NODE = 3;
const wait = (duration) => new Promise((resolve) => globalThis.setTimeout(resolve, duration));

function appendCharacter(parent, character) {
  const last = parent.lastChild;
  if (last?.nodeType === TEXT_NODE) last.appendData(character);
  else parent.append(character);
}

function prepareBlockStream(root) {
  const operations = [];
  let characterCount = 0;

  const extractChildren = (parent) => {
    const children = [...parent.childNodes];
    parent.replaceChildren();

    for (const node of children) {
      if (node.nodeType === TEXT_NODE) {
        const text = node.data;
        characterCount += [...text].length;
        node.data = '';
        operations.push({ parent, node, text });
      } else {
        operations.push({ parent, node });
        if (!node.hasAttribute?.('data-stream-atomic')) extractChildren(node);
      }
    }
  };

  extractChildren(root);
  return { operations, characterCount };
}

async function appendStreamedBlock(content, block, tokenDelay, tokenBatchSize) {
  const { operations, characterCount } = prepareBlockStream(block);
  const delay = getTypingDelay(characterCount, tokenDelay);
  block.classList.add('is-visible', 'is-streaming');
  block.setAttribute('aria-busy', 'true');
  block.setAttribute('inert', '');
  content.append(block);

  const shouldPause = createTokenPacer(tokenBatchSize);
  for (const { parent, node, text } of operations) {
    parent.append(node);
    if (!text) continue;
    for (const character of text) {
      node.appendData(character);
      if (delay > 0 && shouldPause()) await wait(delay);
    }
  }

  block.classList.remove('is-streaming');
  block.removeAttribute('aria-busy');
  block.removeAttribute('inert');
}

export function createConversation(profile, imageLightbox) {
  const node = element('section', {
    className: 'conversation',
    attributes: { 'aria-label': 'Conversation' },
  });

  function addUserMessage(prompt) {
    node.append(
      element(
        'article',
        { className: 'message user-message' },
        element('div', { className: 'user-bubble', text: prompt }),
      ),
    );
  }

  function addAgentMessage() {
    const content = element('div');
    const article = element(
      'article',
      { className: 'message agent-message' },
      element(
        'div',
        { className: 'mini-agent', attributes: { 'aria-hidden': 'true' } },
        element('img', { attributes: { src: asset(site.assets.avatar), alt: '' } }),
      ),
      element(
        'div',
        { className: 'agent-answer' },
        element('div', { className: 'agent-name', text: site.agentName }),
        content,
      ),
    );
    node.append(article);

    let paragraph = null;
    let loader = null;
    let thinkingProcess = null;
    let imageProcess = null;
    let imagePreload = null;
    let emphasisList = null;
    let emphasisListStrong = null;

    function answerParagraph() {
      if (!paragraph) {
        paragraph = element('p', { className: 'answer-text' });
        content.append(paragraph);
      }
      return paragraph;
    }

    return {
      showLoader() {
        loader = element(
          'div',
          {
            className: 'answer-loader',
            attributes: { role: 'status', 'aria-label': 'Loading answer' },
          },
          element(
            'span',
            { className: 'process-dots', attributes: { 'aria-hidden': 'true' } },
            element('i'), element('i'), element('i'),
          ),
        );
        content.append(loader);
      },
      hideLoader() {
        if (!loader) return;
        loader.remove();
        loader = null;
      },
      showThinking(message = 'Thinking') {
        if (!thinkingProcess) {
          thinkingProcess = element('div', {
            className: 'thinking-process',
            attributes: { role: 'status' },
          });
          content.append(thinkingProcess);
        }
        // A fresh label restarts the shimmer on each stage.
        thinkingProcess.replaceChildren(element('span', {
          className: 'thinking-process-text', text: message,
        }));
      },
      hideThinking() {
        if (!thinkingProcess) return;
        thinkingProcess.remove();
        thinkingProcess = null;
      },
      finishThinking(durationSeconds, detail) {
        this.hideThinking();
        const roundedDuration = Math.round(durationSeconds);
        const durationUnit = roundedDuration === 1 ? 'second' : 'seconds';
        const record = element('div', { className: 'thought-record' });
        const label = `Thought for ${roundedDuration} ${durationUnit}`;
        if (!detail) {
          record.textContent = label;
          content.append(record);
          return;
        }
        const panel = element(
          'div',
          {
            className: 'thought-record-panel',
            attributes: { 'aria-hidden': 'true' },
          },
          element(
            'div',
            { className: 'thought-record-panel-inner' },
            element('div', { className: 'thought-record-detail', text: detail }),
          ),
        );
        const toggle = element(
          'button',
          {
            className: 'thought-record-toggle',
            attributes: { type: 'button', 'aria-expanded': 'false' },
          },
          element('span', { text: label }),
          element('span', {
            className: 'thought-record-chevron',
            text: '›',
            attributes: { 'aria-hidden': 'true' },
          }),
        );
        toggle.addEventListener('click', () => {
          const expanded = toggle.getAttribute('aria-expanded') !== 'true';
          toggle.setAttribute('aria-expanded', String(expanded));
          panel.setAttribute('aria-hidden', String(!expanded));
          record.classList.toggle('is-open', expanded);
        });
        record.append(toggle, panel);
        content.append(record);
      },
      showError(message) {
        content.append(element('p', { className: 'answer-error', text: message }));
      },
      appendToken(character, link = null, strong = false) {
        const text = answerParagraph();
        const last = text.lastChild;
        if (link) {
          if (last?.localName !== 'a' || last.getAttribute('href') !== link.href) {
            text.append(element('a', {
              className: 'inline-answer-link',
              attributes: { href: link.href, target: '_blank', rel: 'noreferrer' },
            }));
          }
        } else if (strong) {
          if (last?.localName !== 'strong') text.append(element('strong'));
        } else {
          appendCharacter(text, character);
          return;
        }
        appendCharacter(text.lastChild, character);
      },
      async appendBlocks(blocks, tokenDelay = 8, tokenBatchSize = 1) {
        const prefersReducedMotion = globalThis.matchMedia?.(
          '(prefers-reduced-motion: reduce)',
        ).matches;
        const delay = prefersReducedMotion ? 0 : tokenDelay;
        for (const block of renderAnswerBlocks(blocks, profile)) {
          await appendStreamedBlock(content, block, delay, tokenBatchSize);
        }
      },
      startEmphasisList() {
        emphasisList = element('ul', {
          className: 'response-detail response-list is-visible',
        });
        content.append(emphasisList);
      },
      startEmphasisListItem() {
        if (!emphasisList) return;
        emphasisListStrong = element('strong');
        emphasisList.append(element('li', {}, emphasisListStrong));
      },
      appendEmphasisListToken(character) {
        if (!emphasisListStrong) return;
        appendCharacter(emphasisListStrong, character);
      },
      endEmphasisListItem() {
        emphasisListStrong = null;
      },
      endEmphasisList() {
        emphasisList = null;
        emphasisListStrong = null;
      },
      appendFollowUps(topics, onAsk) {
        const followUps = createFollowUpSuggestions(topics, onAsk);
        if (followUps) content.append(followUps);
      },
      appendUnknownExplanation() {
        answerParagraph().prepend(createRoutingExplanationTrigger());
      },
      showImageProcess(message, image) {
        if (image) {
          imagePreload = preloadImage(image.src, { fetchPriority: 'high' });
          if (image.fullSrc && image.fullSrc !== image.src) {
            preloadImage(image.fullSrc, { fetchPriority: 'low' });
          }
        }
        imageProcess = element(
          'div',
          { className: 'image-process', attributes: { role: 'status' } },
          element(
            'span',
            { className: 'image-process-mark', attributes: { 'aria-hidden': 'true' } },
            element('i'),
            element('i'),
          ),
          element(
            'span',
            { className: 'image-process-copy' },
            element('strong', { text: message }),
            element('span', { className: 'image-progress-track' }, element('i')),
          ),
        );
        content.append(imageProcess);
      },
      updateImageProcess(message) {
        if (!imageProcess) return;
        imageProcess.querySelector('strong').textContent = message;
        imageProcess.classList.add('is-finishing');
      },
      async appendImage(image) {
        const resolvedImage = {
          src: asset(image.src),
          fullSrc: asset(image.fullSrc || image.src),
          alt: image.alt,
        };
        const preloaded = await (imagePreload
          || preloadImage(image.src, { fetchPriority: 'high' }));
        const result = preloaded.image || element('img');
        result.className = 'image-result';
        result.src = resolvedImage.src;
        result.alt = resolvedImage.alt;
        const trigger = element(
          'button',
          {
            className: 'image-result-trigger',
            attributes: { type: 'button', 'aria-label': `Enlarge ${image.alt}` },
            events: {
              click: () => imageLightbox.open(
                { src: resolvedImage.fullSrc, alt: resolvedImage.alt },
                trigger,
              ),
            },
          },
          result,
        );
        if (!preloaded.loaded && !result.complete) {
          await new Promise((resolve) => {
            result.addEventListener('load', resolve, { once: true });
            result.addEventListener('error', resolve, { once: true });
          });
        }
        imageProcess?.remove();
        imageProcess = null;
        imagePreload = null;
        content.append(trigger);
        requestAnimationFrame(() => result.classList.add('is-visible'));
      },
    };
  }

  return { node, addUserMessage, addAgentMessage };
}
