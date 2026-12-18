import { asset, element } from '../api/dom.js';
import './profile-form.css';

const field = (label, control) => element('label', { className: 'pub-field' },
  element('span', { text: label }), control);
const input = (name, value, placeholder, attributes = {}) => element('input', {
  attributes: { name, type: 'text', value, placeholder, required: true, ...attributes },
});
const button = (text, click, className = '') => element('button', {
  className: `pub-btn ${className}`, text, attributes: { type: 'button' }, events: { click },
});

function iconField(icon, icons) {
  const preview = element('img', { attributes: { alt: '', width: 28, height: 28 } });
  const select = element('select', { attributes: { name: 'icon', required: true } },
    element('option', { text: 'Select icon', attributes: { value: '' } }),
    icons.map((path) => element('option', { text: path.split('/').pop(), attributes: { value: path } })),
  );
  function update() {
    preview.hidden = !select.value;
    if (select.value) preview.src = asset(select.value);
  }
  select.value = icon || '';
  select.addEventListener('change', update);
  update();
  return element('div', { className: 'pub-logo' }, field('Icon', select), preview);
}

function reviewerFields(entry) {
  const organization = input('organization', entry.organization, 'ICML');
  const years = input('years', entry.years?.join(', '), '2026, 2027');
  return {
    fields: [field('Organization', organization), field('Years', years)],
    read() {
      const values = years.value.split(',').map((year) => year.trim());
      if (!organization.value.trim()) throw new Error('Enter an organization for each reviewer role.');
      if (!values.every((year) => /^[1-9]\d{3}$/.test(year))) {
        throw new Error('Separate four-digit years with commas, e.g. 2026, 2027.');
      }
      return { organization: organization.value.trim(), years: values.map(Number) };
    },
  };
}

function teachingFields(entry) {
  const course = input('course', entry.course, 'Course title');
  const teacher = input('teacher', entry.teacher, 'Name');
  const semesters = input('semesters', entry.semesters?.join(', '), 'Fall 2026, Spring 2027');
  return {
    fields: [field('Course', course), field('Teacher', teacher), field('Semesters', semesters)],
    read() {
      const terms = semesters.value.split(',').map((term) => term.trim());
      if (!course.value.trim() || !teacher.value.trim()) throw new Error('Enter the course and teacher.');
      if (!terms.every((term) => /^(Spring|Summer|Fall|Winter) \d{4}$/.test(term))) {
        throw new Error('Separate semesters with commas, e.g. Fall 2026, Spring 2027.');
      }
      return { course: course.value.trim(), teacher: teacher.value.trim(), semesters: terms };
    },
  };
}

function internshipFields(entry, links) {
  const name = input('name', entry.name, 'Company name');
  const url = input('url', entry.url ?? links[entry.hrefKey], 'https://…', { type: 'url' });
  const period = input('period', entry.period, 'September 2026 – Present');
  // Keep rich-text bullets intact when editing another field or reordering lines.
  const bullets = entry.details ?? [];
  const lines = bullets.map((parts) => parts.map((part) =>
    typeof part === 'string' ? part : part.text).join(''));
  const details = element('textarea', {
    text: lines.join('\n'), attributes: { name: 'details', rows: 3, placeholder: 'One bullet per line' },
  });
  return {
    fields: [field('Company', name), field('Website', url), field('Period', period)],
    extra: field('Details · one bullet per line', details),
    read() {
      if (!name.value.trim() || !period.value.trim()) throw new Error('Enter the company and period.');
      if (!/^https?:\/\/[^\s\\]+$/i.test(url.value.trim()) || !URL.canParse(url.value.trim())) {
        throw new Error('Enter a company website starting with http:// or https://.');
      }
      const edited = details.value.split('\n').map((line) => line.trim()).filter(Boolean);
      return {
        name: name.value.trim(), url: url.value.trim(), period: period.value.trim(),
        details: details.value === details.defaultValue
          ? bullets
          : edited.map((line) => bullets[lines.indexOf(line)] ?? [line]),
      };
    },
  };
}

function editableList({ group, title, item, entries = [], icons, fields }) {
  const rows = [];
  const list = element('div', { className: 'profile-rows' });
  const add = button(`Add ${item}`, () => {
    append({});
    refresh();
    rows.at(-1).node.querySelector('input').focus();
  });

  function refresh() {
    list.replaceChildren(...rows.map(({ node, up, down, remove }, index) => {
      up.disabled = index === 0;
      down.disabled = index === rows.length - 1;
      up.setAttribute('aria-label', `Move ${item} ${index + 1} up`);
      down.setAttribute('aria-label', `Move ${item} ${index + 1} down`);
      remove.setAttribute('aria-label', `Remove ${item} ${index + 1}`);
      return node;
    }));
  }

  function append(entry) {
    const editor = fields(entry);
    const logo = iconField(entry.icon, icons);
    function move(offset) {
      const index = rows.indexOf(row);
      rows.splice(index, 1);
      rows.splice(index + offset, 0, row);
      refresh();
      row.node.querySelector('input').focus();
    }
    const up = button('↑', () => move(-1));
    const down = button('↓', () => move(1));
    const remove = button('Remove', () => {
      rows.splice(rows.indexOf(row), 1);
      refresh();
    }, 'pub-danger');
    const node = element('div', { className: 'profile-row pub-grid' },
      editor.fields, logo, editor.extra, element('div', { className: 'profile-controls' }, up, down, remove));
    const row = {
      node, up, down, remove,
      read: () => ({ ...entry, ...editor.read(), icon: logo.querySelector('select').value }),
    };
    rows.push(row);
  }

  entries.forEach(append);
  refresh();
  return {
    node: element('section', { className: 'pub-section', attributes: { 'data-group': group } },
      title && element('h3', { className: 'pub-section-title', text: title }), list, add),
    read: () => rows.map((row) => row.read()),
  };
}

export function createProfileForm({ section, value, icons, links = {}, onConfirm, onCancel }) {
  const services = section === 'services';
  const title = services ? 'Edit academic service' : 'Edit internships';
  const groups = services
    ? [
      editableList({ group: 'academic', title: 'Conference Reviewer', item: 'reviewer',
        entries: value.academic, icons, fields: reviewerFields }),
      editableList({ group: 'teachingAssistants', title: 'Teaching Assistant', item: 'course',
        entries: value.teachingAssistants, icons, fields: teachingFields }),
    ]
    : [editableList({ group: 'internships', item: 'internship', entries: value, icons,
      fields: (entry) => internshipFields(entry, links) })];
  const message = element('div', { className: 'pub-form-message', attributes: { role: 'alert' } });
  const form = element('form', {
    className: 'pub-editor profile-form',
    attributes: { 'aria-label': title, 'data-section': section, autocomplete: 'off' },
  }, element('h2', { text: title }), groups.map((group) => group.node),
  element('footer', { className: 'pub-footer' }, message,
    element('div', { className: 'pub-actions' }, button('Cancel', onCancel),
      element('button', { className: 'pub-btn pub-primary', text: 'Confirm', attributes: { type: 'submit' } }))));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    message.textContent = '';
    try {
      const [first, second] = groups.map((group) => group.read());
      onConfirm(services ? { ...value, academic: first, teachingAssistants: second } : first);
    } catch (error) {
      message.textContent = error.message;
    }
  });
  return form;
}
