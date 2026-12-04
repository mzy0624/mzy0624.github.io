import { element } from '../api/dom.js';
import { fastResponseTiming } from '../api/response-process.js';
import { site } from '../data/site.js';

export const COMPOSER_PLACEHOLDER = site.composerPlaceholder;

let composerSequence = 0;

function composerIcon(pathData, attributes = {}) {
  const namespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(namespace, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', pathData);
  for (const [name, value] of Object.entries({ fill: 'currentColor', ...attributes })) {
    path.setAttribute(name, value);
  }
  icon.append(path);
  return icon;
}

export function createComposer({ onSubmit }) {
  let thinkingEnabled = true;
  let fastResponse = true;
  const fastTooltipId = `fast-response-tooltip-${++composerSequence}`;
  const input = element('textarea', {
    attributes: {
      rows: '1',
      maxlength: '280',
      placeholder: COMPOSER_PLACEHOLDER,
      autocomplete: 'off',
      'aria-label': 'Ask a question',
    },
  });

  const fastToggle = element('button', {
    className: 'composer-toggle fast-response-toggle',
    attributes: {
      type: 'button',
      'aria-label': 'Fast response',
      'aria-pressed': 'true',
      'aria-describedby': fastTooltipId,
    },
    events: {
      click() {
        if (fastToggle.disabled) return;
        fastResponse = !fastResponse;
        fastToggle.setAttribute('aria-pressed', String(fastResponse));
      },
    },
  }, composerIcon('M13 2 4 14h7l-1 8L20 9h-7z'));

  const fastControl = element(
    'span',
    { className: 'fast-response-control' },
    fastToggle,
    element('span', {
      className: 'composer-tooltip',
      text: `${fastResponseTiming.speed}× speed`,
      attributes: { id: fastTooltipId, role: 'tooltip' },
    }),
  );

  const thinkingToggle = element('button', {
    className: 'composer-toggle thinking-toggle',
    text: 'Thinking',
    attributes: {
      type: 'button',
      'aria-label': 'Thinking',
      'aria-pressed': 'true',
    },
    events: {
      click() {
        if (thinkingToggle.disabled) return;
        thinkingEnabled = !thinkingEnabled;
        thinkingToggle.setAttribute('aria-pressed', String(thinkingEnabled));
      },
    },
  });

  const send = element('button', {
    className: 'send-button',
    attributes: { type: 'submit', disabled: true, 'aria-label': 'Send question' },
  }, composerIcon('M12 19V5m-6 6 6-6 6 6', {
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.75',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }));

  const resize = () => {
    // Keep the same text width when wrapping; only the height and alignment change.
    input.style.height = 'auto';
    const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
    const isMultiline = input.value.length > 0
      && input.scrollHeight > lineHeight * 1.5;

    form.classList.toggle('is-multiline', isMultiline);
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 128)}px`;
    send.disabled = !input.value.trim();
  };

  const form = element(
    'form',
    {
      className: 'composer',
      events: {
        submit(event) {
          event.preventDefault();
          const prompt = input.value.trim();
          if (!prompt || send.disabled) return;
          input.value = '';
          resize();
          onSubmit(prompt);
        },
      },
    },
    input,
    element(
      'div',
      { className: 'composer-meta' },
      fastControl,
      thinkingToggle,
      send,
    ),
  );

  input.addEventListener('input', resize);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  return {
    node: form,
    input,
    get thinkingEnabled() {
      return thinkingEnabled;
    },
    get fastResponse() {
      return fastResponse;
    },
    setBusy(busy) {
      input.disabled = busy;
      fastToggle.disabled = busy;
      thinkingToggle.disabled = busy;
      send.disabled = busy || !input.value.trim();
      form.classList.toggle('is-busy', busy);
    },
    focus() {
      input.focus({ preventScroll: true });
    },
    reset() {
      input.value = '';
      input.disabled = false;
      fastToggle.disabled = false;
      thinkingToggle.disabled = false;
      resize();
    },
  };
}
