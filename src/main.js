import './styles/main.css';
import './styles/desktop.css';
import './styles/mobile.css';
import { AcademicAgent } from './api/academic-agent.js';
import { mount } from './api/dom.js';
import { deferredImageAssets, preloadImagesLazily } from './api/image-preloader.js';
import { recordPageVisit } from './api/visitor-counter.js';
import {
  dismissStartupLoader,
  markStartupAssetsReady,
  prepareStartupAssets,
  showStartupLoaderError,
  waitForCriticalDomImages,
} from './api/startup-loader.js';
import { createAcademicAgentApp } from './app.js';
import { answers, commonRepeatAnswers, labels } from './data/intents.js';
import { profile } from './data/profile.js';
import { site } from './data/site.js';
import { suggestionPlacements } from './data/suggestion-placements.js';
import { createBrowserIntentModel } from './models/create-browser-intent-model.js';
import { DeterministicIntentModel } from './models/deterministic-intent-model.js';

async function bootstrap() {
  const startup = await prepareStartupAssets(profile);
  const deterministicFallback = new DeterministicIntentModel({
    intents: labels,
    fallbackId: 'unknown',
  });
  const model = createBrowserIntentModel({
    intents: labels,
    fallbackModel: deterministicFallback,
    siteBaseUrl: document.baseURI,
  });
  const agent = new AcademicAgent({
    model,
    intents: labels,
    answers,
    suggestionPlacements,
    commonRepeatAnswers,
  });
  const viewProfile = import.meta.env.DEV ? { ...profile } : profile;
  const app = createAcademicAgentApp({ agent, profile: viewProfile });

  mount(document.getElementById('app'), app);
  await waitForCriticalDomImages(startup.paths);
  markStartupAssetsReady();
  await dismissStartupLoader(document.getElementById('startup-loader'));

  if (import.meta.env.PROD) recordPageVisit(site.mapMyVisitors);
  if (import.meta.env.DEV) {
    let editor;
    if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      editor = import('./dev/local-editor.js')
        .then(({ installLocalEditor }) => installLocalEditor(app, viewProfile));
      editor.catch((error) => console.error('Could not start the local editor.', error));
    } else {
      import.meta.hot?.on('publications:changed', () => location.reload());
    }
    if (import.meta.hot) {
      import.meta.hot.accept('./data/profile.js', async (module) => {
        const refresh = await editor;
        if (!refresh) return location.reload();
        await refresh(module?.profile);
      });
    }
  }

  // Only begin warming profile logos, answer icons, and portrait media after
  // every critical image has been painted and the startup layer is gone.
  void preloadImagesLazily(deferredImageAssets(profile, answers));
}

bootstrap().catch((error) => {
  showStartupLoaderError(document.getElementById('startup-loader'));
  console.error('Unable to initialize the academic Agent.', error);
});
