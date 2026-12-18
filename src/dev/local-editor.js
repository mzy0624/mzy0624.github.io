import { control } from './editor-ui.js';
import { createProfileEditor } from './profile-editor.js';
import { createPublicationEditor } from './publication-editor.js';
import './publication-editor.css';

export function installLocalEditor(app, profile) {
  const publications = createPublicationEditor(profile);
  const sections = createProfileEditor(profile);
  const admin = control('Admin', toggleAdmin, 'pub-admin');
  admin.setAttribute('aria-pressed', 'false');
  app.querySelector('.site-header').append(admin);
  let enabled = false;

  async function toggleAdmin() {
    admin.disabled = true;
    try {
      const [papers, details] = enabled ? [] : await Promise.all([publications.load(), sections.load()]);
      enabled = !enabled;
      publications.setEnabled(enabled, papers);
      sections.setEnabled(enabled, details);
      admin.setAttribute('aria-pressed', String(enabled));
      admin.textContent = 'Admin';
      admin.removeAttribute('title');
    } catch (error) {
      admin.textContent = 'Retry admin';
      admin.title = error.message;
    } finally {
      admin.disabled = false;
    }
  }

  // Wait for streaming to finish before attaching controls to each answer.
  function register(list) {
    if (list.hasAttribute('aria-busy')) return;
    if (list.matches('.publication-list')) publications.register(list);
    if (list.matches('.service-list')) sections.register(list, 'services');
    if (list.matches('.internship-list')) sections.register(list, 'internships');
  }

  const main = app.querySelector('.main-shell');
  const observer = new MutationObserver((changes) => {
    for (const { target } of changes) register(target);
  });
  observer.observe(main, { subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
  main.querySelectorAll('.response-detail').forEach(register);

  // Profile saves should refresh these lists, not reset the conversation
  // or discard unrelated drafts. Other profile changes still need a reload.
  return async (next) => {
    const otherFields = ({ services, internships, links, publications, ...rest }) => JSON.stringify(rest);
    if (!next || otherFields(next) !== otherFields(profile)) return location.reload();
    try {
      await sections.refresh();
    } catch (error) {
      console.error('Could not refresh profile.', error);
    }
  };
}
