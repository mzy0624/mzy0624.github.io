import { element } from '../api/dom.js';
import './publication-resources.css';

const attachments = [
  ['pdf', 'PDF', 'paper.pdf'],
  ['code', 'Code', 'code.zip'],
  ['poster', 'Poster', 'poster.png'],
  ['bib', 'BibTeX', 'citation.bib'],
];

function urlInput(label, value = '') {
  return element('input', {
    attributes: { type: 'url', 'aria-label': label, placeholder: 'https://…', value },
  });
}

function readUrl(input) {
  const value = input.value.trim();
  try {
    if (/^https?:\/\/\S+$/i.test(value) && new URL(value).hostname) return value;
  } catch {
    // Fall through to a field-specific error for malformed URLs.
  }
  input.focus();
  throw new Error(`${input.getAttribute('aria-label')} must start with http:// or https:// and have a valid host.`);
}

function attachmentRow(key, label, filename, currentUrl, hasFile, staged) {
  const extension = filename.slice(filename.lastIndexOf('.'));
  const options = [
    hasFile ? ['local', 'Local file'] : ['none', 'None'],
    ['url', 'URL'],
    ['upload', hasFile ? 'Replace file' : 'Upload file'],
    ...(hasFile ? [['remove', 'Remove file']] : []),
  ];
  const source = element('select', { attributes: { 'aria-label': `${label} source` } },
    options.map(([value, text]) => element('option', { text, attributes: { value } })),
  );
  let selectedFile = staged?.uploads?.[key];
  if (selectedFile) source.value = 'upload';
  else if (staged?.change.removeFiles?.includes(key)) source.value = 'remove';
  else if (currentUrl) source.value = 'url';

  const url = urlInput(`${label} URL`, currentUrl);
  const picker = element('input', {
    attributes: { type: 'file', accept: extension, 'aria-label': `${label} file`, hidden: true },
  });
  const choose = element('button', {
    className: 'pub-btn',
    attributes: { type: 'button', 'aria-label': `Choose ${label} file (${extension})` },
    events: { click: () => picker.click() },
  });
  const control = element('div', { className: 'pub-resource-control' });
  const node = element(
    'div', { className: 'pub-resource-row' },
    element('span', { className: 'pub-resource-label', text: label }),
    element('label', { className: 'pub-field' }, source),
    control,
    picker,
  );

  function render() {
    if (source.value === 'url') {
      control.replaceChildren(element('label', { className: 'pub-field' }, url));
      if (hasFile) control.append(element('span', {
        className: 'pub-hint', text: `The link takes priority. ${filename} stays on disk.`,
      }));
      return;
    }
    if (source.value === 'remove') {
      control.replaceChildren(element('span', {
        className: 'pub-resource-warning', text: `${filename} will be removed on submission.`,
      }));
      return;
    }
    const file = source.value === 'upload' && selectedFile;
    const name = file ? file.name : source.value === 'local' ? filename : extension.toUpperCase();
    choose.textContent = file || source.value === 'local' ? 'Replace' : 'Choose file';
    control.replaceChildren(element(
      'div', { className: 'pub-resource-file' },
      element('span', { text: name, attributes: { title: name } }),
      choose,
    ));
  }

  source.addEventListener('change', render);
  picker.addEventListener('change', () => {
    if (!picker.files.length) return;
    selectedFile = picker.files[0];
    source.value = 'upload';
    render();
  });
  render();

  function collect({ resources, uploads, removeFiles }) {
    if (source.value === 'url') resources[key] = readUrl(url);
    if (source.value === 'remove') removeFiles.push(key);
    if (source.value === 'upload') {
      const file = selectedFile;
      if (!file?.size || !file.name.toLowerCase().endsWith(extension)) {
        choose.focus();
        throw new Error(`Choose a non-empty ${extension} file for ${label}.`);
      }
      uploads[key] = file;
    }
  }
  return { node, collect };
}

export function createResourceFields({ record, files = {}, staged }) {
  const official = urlInput('Official page URL', record.resources?.official);
  const rows = attachments.map(([key, label, filename]) => (
    attachmentRow(key, label, filename, record.resources?.[key], files[key], staged)
  ));
  const node = element(
    'section', { className: 'pub-section' },
    element('h3', { className: 'pub-section-title', text: 'Links & files' }),
    element('label', { className: 'pub-field' }, element('span', { text: 'Official page URL' }), official),
    rows.map((row) => row.node),
  );

  function read() {
    const result = { resources: {}, removeFiles: [], uploads: {} };
    if (official.value.trim()) result.resources.official = readUrl(official);
    rows.forEach((row) => row.collect(result));
    const size = Object.values(result.uploads).reduce((total, file) => total + file.size, 0);
    if (size > 96 * 1024 * 1024) throw new Error('Upload up to 96 MiB of files per save.');
    return result;
  }
  return { node, read };
}
