import { renderAnswerBlocks } from '../components/answers.js';
import { control, previewControls, requestEditor, reveal, toolbar } from './editor-ui.js';
import { createProfileForm } from './profile-form.js';

// Use the existing link table without rewriting a URL that another answer may share.
export function internshipChange(entries, existing) {
  const links = {};
  const keys = new Map(Object.entries(existing).map(([key, url]) => [url, key]));
  let counter = 1;
  const value = entries.map(({ url, ...entry }) => {
    if (entry.hrefKey && existing[entry.hrefKey] === url) return entry;
    if (!keys.has(url)) {
      while (Object.hasOwn(existing, 'internship' + counter)) counter++;
      const key = 'internship' + counter++;
      links[key] = url;
      keys.set(url, key);
    }
    return { ...entry, hrefKey: keys.get(url) };
  });
  return { value, links };
}

export function createProfileEditor(profile) {
  const lists = new Map();
  const drafts = new Map();
  const pending = new Map();
  const load = () => requestEditor('profile');
  let catalog;
  let enabled = false;

  function register(list, section) {
    if (lists.has(list)) return;
    lists.set(list, section);
    if (enabled) render(list, section);
  }

  function update(next = catalog) {
    catalog = next;
    for (const section of ['services', 'internships']) {
      profile[section] = pending.get(section)?.change.value ?? catalog[section];
    }
    profile.links = { ...catalog.links, ...pending.get('internships')?.change.links };
    for (const [list, section] of lists) render(list, section);
  }

  function edit(list, section) {
    const previous = pending.get(section);
    if (!enabled || previous?.saving) return;
    // One open form per section. Reopening the same answer in another chat
    // moves the draft instead of creating a second, conflicting copy.
    let draft = drafts.get(section);
    if (!draft) {
      const version = previous?.change.version ?? catalog.versions[section];
      const form = createProfileForm({
        section, value: profile[section], icons: catalog.icons, links: profile.links,
        onCancel() {
          drafts.delete(section);
          update();
          reveal(draft.list);
        },
        onConfirm(value) {
          const fields = section === 'internships' ? internshipChange(value, catalog.links) : { value };
          pending.set(section, { change: { section, version, ...fields } });
          drafts.delete(section);
          update();
          reveal(draft.list);
        },
      });
      draft = { form };
      drafts.set(section, draft);
    }
    draft.list = list;
    update();
    reveal(draft.form);
  }

  async function submit(section, item) {
    if (!enabled || item.saving || pending.get(section) !== item || drafts.has(section)) return;
    item.saving = true;
    item.error = '';
    update();
    try {
      const next = await requestEditor('profile', item.change);
      pending.delete(section);
      update(next);
      if (enabled) {
        for (const [list, type] of lists) {
          if (type === section) list.querySelector('.pub-status').textContent = 'Saved to disk';
        }
      }
    } catch (error) {
      item.saving = false;
      item.error = error.message;
      update();
    }
  }

  function render(list, section) {
    const draft = drafts.get(section);
    if (enabled && draft?.list === list) {
      if (draft.form.parentNode !== list) list.replaceChildren(draft.form);
      return;
    }
    const [fresh] = renderAnswerBlocks([{ type: section }], profile);
    list.replaceChildren(...fresh.childNodes);
    if (!enabled) return;
    const item = pending.get(section);
    const open = () => edit(list, section);
    if (!item || draft) {
      list.prepend(toolbar(control(draft ? 'Resume editing' : 'Edit', open, 'pub-btn pub-edit')));
      return;
    }
    list.prepend(previewControls(item, {
      edit: open,
      discard() {
        pending.delete(section);
        update();
      },
      submit: () => submit(section, item),
    }));
  }

  return {
    load,
    register,
    setEnabled(active, next) {
      enabled = active;
      update(next);
    },
    async refresh() {
      const next = await load();
      if (!catalog || Object.keys(next.versions).some((key) => catalog.versions[key] !== next.versions[key])) {
        update(next);
      }
    },
  };
}
