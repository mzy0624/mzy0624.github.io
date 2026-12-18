import { asset, element } from '../api/dom.js';
import { publicationGroupDefinitions } from '../data/publication-groups.js';
import { getPublicationIcon } from '../data/publication-icons.js';
import { createAuthorFields } from './publication-authors.js';
import { createResourceFields } from './publication-resources.js';

function field(label, input) {
  return element('label', { className: 'pub-field' }, element('span', { text: label }), input);
}

function select(options, value) {
  const control = element('select', {}, options.map(([value, text]) =>
    element('option', { text, attributes: { value } })));
  control.value = value;
  return control;
}

function textInput(value, attributes) {
  return element('input', { attributes: { type: 'text', value: value || '', ...attributes } });
}

function button(text, className = '', type = 'button') {
  return element('button', { className: `pub-btn ${className}`, text, attributes: { type } });
}

function metadata(record, logos, icons) {
  const title = element('textarea', { text: record.title || '', attributes: { rows: 2, required: true } });
  const id = textInput(record.id?.replace(/^private-/, ''), {
    required: true, placeholder: 'e.g. rncme', pattern: '[a-z0-9]+(?:-[a-z0-9]+)*',
    title: 'Use lowercase letters, digits and single hyphens.',
  });
  const isPrivate = element('input', {
    attributes: { type: 'checkbox', checked: record.id?.startsWith('private-') },
  });
  const type = select(publicationGroupDefinitions.map(({ type, heading }) => [type, heading]), record.type);
  const year = textInput(record.year, { required: true, inputmode: 'numeric', pattern: '[0-9]{4}', maxlength: 4 });
  const venueShort = textInput(record.venueShort, { required: true, placeholder: 'ICML 2026' });
  const venue = element('textarea', {
    text: record.venue || '', attributes: { required: true, rows: 2, placeholder: 'Full citation without “In:”' },
  });
  const topic = textInput(record.topic, { placeholder: 'Optional' });
  const summary = element('textarea', {
    text: record.summary || '', attributes: { rows: 3, placeholder: 'Optional summary' },
  });
  const logo = select([['', 'Automatic'], ...logos.map((name) => [name, name])], record.logo?.trim() || '');
  const preview = element('img', { attributes: { alt: '', width: 28, height: 28 } });
  function refreshIcon() {
    const path = getPublicationIcon({ logo: logo.value, venue: venue.value, venueShort: venueShort.value }, icons);
    preview.hidden = !path;
    if (path) preview.src = asset(path);
  }
  for (const input of [logo, venueShort, venue]) input.addEventListener('input', refreshIcon);
  refreshIcon();

  const folder = element('span', { className: 'pub-hint' });
  const slug = () => (isPrivate.checked ? 'private-' : '') + id.value.trim();
  function refreshFolder() {
    folder.textContent = `publications/${slug() || '…'}/`;
    id.setCustomValidity(id.value.startsWith('private-') ? 'Use the Private checkbox for the private- prefix.' : '');
  }
  id.addEventListener('input', refreshFolder);
  isPrivate.addEventListener('change', refreshFolder);
  refreshFolder();

  const grid = (...fields) => element('div', { className: 'pub-grid' }, ...fields);
  const node = element('section', { className: 'pub-section' },
    field('Title', title),
    grid(field('Publication ID', id), field('Year', year), element('div', { className: 'pub-visibility' },
      element('label', {}, isPrivate, ' Private · local only'), folder)),
    grid(field('Section', type), field('Venue button', venueShort),
      element('div', { className: 'pub-logo' }, field('Logo', logo), preview)),
    field('Full venue', venue),
    field('Topic', topic), field('TL;DR', summary),
  );
  function read() {
    return {
      id: slug(), type: type.value, title: title.value.trim(), year: year.value,
      venue: venue.value.trim(), venueShort: venueShort.value.trim(),
      ...(logo.value && { logo: logo.value }),
      ...(topic.value.trim() && { topic: topic.value.trim() }),
      ...(summary.value.trim() && { summary: summary.value.trim() }),
    };
  }
  return { node, read };
}

export function createPublicationForm({ entry, catalog, icons, onPreview, onCancel }) {
  const { record, version } = entry;
  const meta = metadata(record, catalog.logos, icons);
  const authors = createAuthorFields(record, catalog.owner);
  const links = createResourceFields(entry);
  const heading = element('h2', { text: version ? 'Edit publication' : 'New publication' });
  const message = element('div', { className: 'pub-form-message', attributes: { role: 'alert' } });
  const confirm = button('Confirm', 'pub-primary', 'submit');
  const cancel = button('Cancel');
  const remove = button('Delete', 'pub-danger');
  const confirmRemove = button('Confirm deletion', 'pub-danger');
  const keep = button('Keep paper');
  const actions = element('div', { className: 'pub-actions' }, version ? remove : null, cancel, confirm);
  const deletion = element('div', { className: 'pub-actions', attributes: { hidden: true } },
    element('span', { text: 'Mark this paper for deletion? Files stay in place until you submit.' }), keep, confirmRemove);
  const form = element('form', {
    className: 'pub-editor',
    attributes: { 'aria-label': heading.textContent, autocomplete: 'off' },
  }, heading, meta.node, authors.node, links.node,
  element('footer', { className: 'pub-footer' }, message, actions, deletion));

  function showDeletion(show) {
    message.textContent = '';
    actions.hidden = show;
    deletion.hidden = !show;
    (show ? keep : remove).focus();
  }

  async function preview(deleting) {
    if (form.hasAttribute('inert')) return;
    message.textContent = '';
    try {
      const change = { originalId: record.id || null, version: version || null };
      let uploads;
      if (!deleting) {
        const fields = meta.read();
        const credits = authors.read();
        const files = links.read();
        change.record = { ...fields, ...credits, resources: files.resources };
        change.removeFiles = files.removeFiles;
        uploads = files.uploads;
      }
      form.setAttribute('inert', '');
      await onPreview(change, uploads);
    } catch (error) {
      message.textContent = error.message;
    } finally {
      form.removeAttribute('inert');
    }
  }

  cancel.addEventListener('click', onCancel);
  remove.addEventListener('click', () => showDeletion(true));
  keep.addEventListener('click', () => showDeletion(false));
  confirmRemove.addEventListener('click', () => preview(true));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (deletion.hidden) preview(false);
  });
  return form;
}
