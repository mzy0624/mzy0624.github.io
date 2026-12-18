import { element } from '../api/dom.js';

export async function requestEditor(resource, change, uploads = {}) {
  const publications = resource === 'publications';
  const header = publications ? 'X-Publication-Editor' : 'X-Profile-Editor';
  const options = { headers: { [header]: '1' } };
  if (change) {
    options.method = publications && !change.record ? 'DELETE' : 'POST';
    options.body = new FormData();
    options.body.set('change', JSON.stringify(change));
    for (const [key, file] of Object.entries(uploads)) options.body.set(key, file);
  }
  const response = await fetch(`/__local/${resource}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to update local data.');
  return data;
}

export function control(text, onClick, className = 'pub-btn') {
  return element('button', {
    text, className, attributes: { type: 'button' }, events: { click: onClick },
  });
}

export function reveal(node) {
  node.scrollIntoView({ block: 'start', behavior: 'instant' });
  node.querySelector('input:not([type=hidden]), textarea, .pub-edit')?.focus({ preventScroll: true });
}

export function toolbar(action) {
  return element('div', { className: 'pub-toolbar' },
    element('span', { className: 'pub-local', text: 'Local editor' }),
    element('span', { className: 'pub-status', attributes: { role: 'status' } }),
    action);
}

export function previewControls(item, { label = 'Preview · Not saved', edit, discard, submit }) {
  const controls = element('div', { className: 'pub-pending' },
    element('span', { text: label }),
    edit ? control('Edit', edit, 'pub-btn pub-edit') : null,
    control('Discard', discard),
    control(item.saving ? 'Submitting…' : 'Submit', submit, 'pub-btn pub-primary'),
    item.error ? element('span', {
      className: 'pub-submit-error', text: item.error, attributes: { role: 'alert' },
    }) : null,
  );
  controls.toggleAttribute('inert', Boolean(item.saving));
  return controls;
}
