import { element } from './api/dom.js';
import { createComposer } from './components/composer.js';
import { createConversation } from './components/conversation.js';
import { createHeader, createHero } from './components/chrome.js';
import { createImageLightbox } from './components/image-lightbox.js';
import { createSidebar } from './components/sidebar.js';
import { createSuggestions } from './components/suggestions.js';
import { shouldShowRoutingExplanation } from './data/routing-explanation.js';

export function createAcademicAgentApp({ agent, profile }) {
  const page = element('div', { className: 'page' });
  const main = element('main', { className: 'main-shell' });
  const hero = createHero();
  const imageLightbox = createImageLightbox();
  const askArea = element('section', { className: 'ask-area' });
  let history = [];
  let busy = false;

  function createSession() {
    return {
      id: agent.activeConversationId,
      title: null,
      conversation: createConversation(profile, imageLightbox),
      visibleTopics: agent.initialSuggestions(),
    };
  }

  let activeSession = createSession();

  const titleFromPrompt = (prompt) => {
    const normalized = prompt.replace(/\s+/g, ' ').trim();
    return normalized.length > 38 ? `${normalized.slice(0, 38)}…` : normalized;
  };

  const refreshHistory = () => {
    sidebar.renderHistory(history, activeSession.id);
  };

  const scrollToLatest = () => {
    window.setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    }, 50);
  };

  async function ask(prompt, requestedIntentId = null) {
    if (busy) return;
    const thinkingEnabled = composer.thinkingEnabled;
    const fastResponse = composer.fastResponse;
    busy = true;
    activeSession.title ??= titleFromPrompt(prompt);
    history = [activeSession, ...history.filter((session) => session !== activeSession)];
    page.classList.add('has-conversation');
    composer.setBusy(true);
    sidebar.setBusy(true);
    const { conversation } = activeSession;
    conversation.addUserMessage(prompt);
    refreshHistory();
    const response = conversation.addAgentMessage();
    let answeredIntentId = null;
    scrollToLatest();

    try {
      for await (const event of agent.ask(prompt, requestedIntentId, { thinkingEnabled, fastResponse })) {
        if (event.type === 'loading-start') response.showLoader();
        if (event.type === 'loading-end') response.hideLoader();
        if (event.type === 'thinking-start' || event.type === 'thinking-update') {
          response.showThinking(event.message);
        }
        if (event.type === 'thinking-end') {
          response.finishThinking(event.durationSeconds, event.detail);
        }
        if (event.type === 'token') response.appendToken(event.value, event.link, event.strong);
        if (event.type === 'blocks') {
          await response.appendBlocks(event.value, event.tokenDelay, event.tokenBatchSize);
        }
        if (event.type === 'emphasis-list-start') response.startEmphasisList();
        if (event.type === 'emphasis-list-item-start') response.startEmphasisListItem();
        if (event.type === 'emphasis-list-token') response.appendEmphasisListToken(event.value);
        if (event.type === 'emphasis-list-item-end') response.endEmphasisListItem();
        if (event.type === 'emphasis-list-end') response.endEmphasisList();
        if (event.type === 'image-start') response.showImageProcess(event.message, event.value);
        if (event.type === 'image-progress') response.updateImageProcess(event.message);
        if (event.type === 'image') await response.appendImage(event.value);
        if (event.type === 'done') {
          answeredIntentId = event.isRepeatResponse ? null : event.intentId;
          if (shouldShowRoutingExplanation(event)) response.appendUnknownExplanation();
        }
      }

      response.appendFollowUps(agent.followUps(answeredIntentId), askTopic);
    } catch (error) {
      response.hideLoader();
      response.hideThinking();
      response.showError('Something went wrong while preparing this answer. Please try again.');
      console.error('Unable to complete the requested answer.', error);
    } finally {
      busy = false;
      composer.setBusy(false);
      sidebar.setBusy(false);
      scrollToLatest();
    }
  }

  const askTopic = (topic) => ask(topic.prompt, topic.id);
  const updateSuggestions = (topics) => {
    activeSession.visibleTopics = topics;
    suggestions.render(topics);
  };
  const composer = createComposer({ onSubmit: ask });
  const suggestions = createSuggestions({
    initialTopics: activeSession.visibleTopics,
    onAsk: askTopic,
    onReplace: (removedId) => {
      const remaining = activeSession.visibleTopics.filter((topic) => topic.id !== removedId);
      const [replacement] = agent.suggestions(1, [...remaining.map((topic) => topic.id), removedId]);
      if (replacement) updateSuggestions([...remaining, replacement]);
    },
    onShuffle: () => updateSuggestions(agent.suggestions()),
  });

  const activateSession = (session) => {
    if (session !== activeSession) {
      activeSession.conversation.node.replaceWith(session.conversation.node);
      activeSession = session;
    }
    const hasMessages = session.title !== null;
    page.classList.toggle('has-conversation', hasMessages);
    suggestions.render(session.visibleTopics);
    composer.reset();
    refreshHistory();
    window.setTimeout(() => {
      window.scrollTo({
        top: hasMessages ? document.body.scrollHeight : 0,
        behavior: 'smooth',
      });
    }, 0);
    composer.focus();
  };

  const newConversation = () => {
    if (busy) return;
    agent.startConversation();
    activateSession(createSession());
  };

  const selectConversation = (conversationId) => {
    if (busy) return;
    const session = history.find(({ id }) => id === conversationId);
    if (!session) return;
    agent.switchConversation(conversationId);
    activateSession(session);
  };

  const pageContent = element(
    'div',
    { className: 'page-content' },
    createHeader(profile),
    main,
  );
  const sidebar = createSidebar({
    profile,
    onNewConversation: newConversation,
    onSelectConversation: selectConversation,
    onExpandedChange: (expanded, mobile) => {
      page.classList.toggle('sidebar-expanded', expanded);
      pageContent.toggleAttribute('inert', expanded && mobile);
    },
  });
  refreshHistory();

  askArea.append(composer.node, suggestions.node);
  main.append(hero, activeSession.conversation.node, askArea);
  page.append(sidebar.node, pageContent);
  return page;
}
