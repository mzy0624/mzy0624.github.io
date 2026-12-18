import { element } from '../api/dom.js';
import { renderAnswerBlocks } from '../components/answers.js';
import { createPublicationForm } from './publication-form.js';
import { createPublicationChanges } from './publication-changes.js';
import { control, previewControls, requestEditor, reveal, toolbar } from './editor-ui.js';

const request = (change, uploads) => requestEditor('publications', change, uploads);

export function createPublicationEditor(profile) {
  const lists = new Set();
  const drafts = new WeakMap();
  const changes = createPublicationChanges();
  let catalog;
  let enabled = false;
  function setEnabled(active, next) {
    enabled = active;
    update(next);
  }

  function update(next = catalog) {
    profile.publications = changes.publications(next);
    catalog = next;
    for (const list of lists) render(list);
  }

  function showDraft(list, { form, id }) {
    const paper = id && list.querySelector(`[data-publication-id="${id}"]`);
    if (paper) paper.replaceChildren(form);
    else list.querySelector('.pub-toolbar').after(form);
  }

  function edit(list, entry, staged) {
    if (!enabled) return;
    if (drafts.has(list)) return reveal(drafts.get(list).form);
    const draft = {
      ...entry, staged,
      record: staged?.change.record || entry?.record || {
        type: 'conference', year: String(new Date().getFullYear()), authors: [catalog.owner],
      },
    };
    const form = createPublicationForm({
      entry: draft, catalog, icons: profile.publicationIcons,
      onCancel() {
        drafts.delete(list);
        render(list);
        reveal(list.querySelector(`[data-publication-id="${draft.record.id}"]`) || list);
      },
      async onPreview(change, uploads) {
        change.originalId = entry?.record.id ?? null;
        const item = await changes.stage(catalog, entry, change, uploads, staged);
        drafts.delete(list);
        update();
        const id = item.change.record?.id || item.change.originalId;
        if (enabled) reveal(list.querySelector(`[data-pending-id="${id}"]`) || list);
      },
    });
    const pending = { form, id: draft.record.id };
    drafts.set(list, pending);
    showDraft(list, pending);
    reveal(form);
  }

  async function submit(list, item) {
    if (item.saving || !enabled || !changes.pending.has(item)) return;
    item.saving = true;
    item.error = '';
    update();
    try {
      const next = await request(item.change, item.uploads);
      changes.discard(item);
      update(next);
      if (!enabled) return;
      const saved = item.change.record && list.querySelector(`[data-publication-id="${item.change.record.id}"]`);
      list.querySelector('.pub-status').textContent = saved ? 'Saved to disk' : 'Moved to backups';
      reveal(saved || list);
    } catch (error) {
      item.saving = false;
      item.error = error.message;
      update();
    }
  }

  function render(list) {
    const [fresh] = renderAnswerBlocks([{ type: 'publications' }], profile);
    list.replaceChildren(...fresh.childNodes);
    if (!enabled) return;
    const bar = toolbar(control('+ Add publication', () => edit(list)));
    list.prepend(bar);
    for (const item of changes.pending) {
      const { record, originalId } = item.change;
      const paper = record && list.querySelector(`[data-publication-id="${record.id}"]`);
      const target = paper || element('div', { className: 'pub-deletion' });
      target.dataset.pendingId = record?.id || originalId;
      const label = record ? 'Preview · Not saved' : `Pending deletion: ${item.entry.record.title}`;
      target.append(previewControls(item, {
        label,
        edit: paper ? () => edit(list, item.entry, item) : null,
        discard() {
          changes.discard(item);
          update();
        },
        submit: () => submit(list, item),
      }));
      if (!paper) bar.after(target);
    }
    for (const paper of list.querySelectorAll('.publication-entry')) {
      const id = paper.dataset.publicationId;
      const actions = paper.querySelector('.paper-actions');
      if (id.startsWith('private-')) actions.append(element('span', { className: 'pub-private', text: 'Private' }));
      if (paper.hasAttribute('data-pending-id')) continue;
      const entry = catalog.entries.find(({ record }) => record.id === id);
      actions.append(control('Edit', () => edit(list, entry), 'paper-action pub-edit'));
    }
    if (drafts.has(list)) showDraft(list, drafts.get(list));
  }

  function register(list) {
    if (lists.has(list) || list.hasAttribute('aria-busy')) return;
    lists.add(list);
    if (enabled) render(list);
  }

  // A second editor or a manual file change may refresh other lists, but
  // never discard an open draft. Its version is checked by the server.
  import.meta.hot?.on('publications:changed', async () => {
    try {
      const next = await request();
      if (!catalog || next.entries.length !== catalog.entries.length || next.entries.some(
        (entry, index) => entry.version !== catalog.entries[index].version,
      )) update(next);
    } catch (error) {
      console.error('Could not refresh publications.', error);
    }
  });

  return { load: () => request(), register, setEnabled };
}
