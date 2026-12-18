import { element } from '../api/dom.js';
import { publicationAuthors } from '../components/answers.js';
import { validatePublicationAuthors } from '../data/publication-authors.js';
import './publication-authors.css';

const field = (label, control) => element(
  'label', { className: 'pub-field' }, label ? element('span', { text: label }) : null, control,
);
const input = (value, attributes = {}) => element('input', { attributes: { type: 'text', value, ...attributes } });
const option = (value, text) => element('option', { attributes: { value }, text });
const button = (text, click, label, disabled) => element('button', {
  className: 'pub-btn', text, events: { click },
  attributes: { type: 'button', disabled, 'aria-label': label, title: label },
});

function authorNote(note, people, remove) {
  const symbol = input(note?.symbol, { placeholder: '†' });
  const text = input(note?.text, { placeholder: 'e.g. Tech lead.' });
  const selected = new Set((note?.authors || []).map((value) => people.find(({ name }) => name.value === value)));
  const summary = element('summary');
  const choices = element('div', { className: 'pub-author-choices' });
  const node = element('div', { className: 'pub-author-note' },
    field('Symbol', symbol), field('Note', text),
    button('×', remove, 'Remove author note'),
    element('details', {}, summary, choices),
  );

  const selection = (rows) => [...selected].filter((row) => rows.includes(row)).map(({ name }) => name.value.trim());
  function update(rows) {
    const describe = () => {
      summary.textContent = selection(rows).join(', ') || 'Choose authors for this note';
    };
    describe();
    choices.replaceChildren(...rows.map((row, index) => {
      const check = element('input', { attributes: { type: 'checkbox', checked: selected.has(row) } });
      check.addEventListener('input', () => {
        if (check.checked) selected.add(row);
        else selected.delete(row);
        describe();
      });
      return element('label', {}, check, row.name.value.trim() || `Author ${index + 1}`);
    }));
  }
  function read(rows) {
    const authors = selection(rows);
    if (!symbol.value.trim() || !text.value.trim() || !authors.length) {
      throw new Error('Each note needs a symbol, a description and at least one author.');
    }
    return { symbol: symbol.value.trim(), text: text.value.trim(), authors };
  }
  return { node, update, read };
}

export function createAuthorFields(record, owner) {
  // Stable identities keep team credit and markers attached when a name is moved or edited.
  let nextId = 0;
  const person = (name, checked = false) => ({
    id: String(++nextId),
    name: input(name, { placeholder: 'Full name or team' }),
    equal: element('input', { attributes: { type: 'checkbox', checked } }),
  });
  const firstCount = record.firstAuthorCount ?? 1;
  let people = (record.authors?.length ? record.authors : [owner])
    .map((name, index) => person(name, firstCount > 1 && index < firstCount));
  let dragged;
  const credit = record.authorCredit;
  const notes = [];
  const list = element('div', { className: 'pub-author-list' });
  const count = element('span', { className: 'pub-hint' });
  const mode = element('select', {},
    option('list', 'Author list'), option('team', 'Team credit'),
  );
  mode.value = credit ? 'team' : 'list';
  const limit = input(record.authorDisplayCount, { type: 'number', min: 1, placeholder: 'All authors' });
  const team = element('select');
  const member = element('select');
  const role = input(credit?.role || 'One of the core contributors');
  const settings = element('div', { className: 'pub-byline-settings' });
  const teamHint = element('span', {
    className: 'pub-hint',
    text: 'Add the team to the full list, usually first. Only the team and contribution are shown. List limits and notes are saved but hidden.',
  });
  const noteList = element('div', { className: 'pub-author-notes' });
  const preview = element('div', { className: 'pub-author-preview' });
  const paste = element('textarea', { attributes: { rows: 3, placeholder: 'One per line, or separated by commas' } });
  const bulk = element('details', { className: 'pub-author-bulk' },
    element('summary', { text: 'Paste a list' }),
    field('Names', paste),
    element('div', { className: 'pub-author-actions' },
      button('Append', () => importNames(false)), button('Replace list', () => importNames(true)),
    ),
  );

  function read() {
    const authors = people.map(({ name }) => name.value.trim());
    if (!authors.length || authors.some((name) => !name)) throw new Error('Enter a name for every author.');
    if (!authors.includes(owner)) throw new Error(`Include ${owner} in the full author list.`);
    const contributors = people.filter(({ equal }) => equal.checked);
    if (contributors.length === 1 || contributors.some((row, index) => row !== people[index])) {
      throw new Error('For equal contribution, select two or more consecutive authors starting with the first, or clear all checks.');
    }
    const result = { authors, firstAuthorCount: contributors.length || 1 };
    if (mode.value === 'team') {
      const chosen = (select) => people.find(({ id }) => id === select.value)?.name.value.trim();
      result.authorCredit = { team: chosen(team), role: role.value.trim(), name: chosen(member) };
      if (!result.authorCredit.team || !result.authorCredit.name || !result.authorCredit.role) {
        throw new Error('Select a team and contributor from the list and enter their role.');
      }
    }
    if (limit.value) result.authorDisplayCount = Number(limit.value);
    if (notes.length) result.authorNotes = notes.map((note) => note.read(people));
    validatePublicationAuthors({ id: record.id || 'new', ...result });
    return result;
  }

  function refreshPreview() {
    try {
      const [names, markers] = publicationAuthors(read(), owner);
      preview.replaceChildren(names, ...markers);
    } catch (error) {
      preview.textContent = error.message;
    }
  }

  function updateChoices() {
    for (const select of [team, member]) {
      const previous = select.value;
      select.replaceChildren(option('', 'Choose from the full list'), ...people.map(({ id, name }, index) => (
        option(id, name.value.trim() || `Author ${index + 1}`)
      )));
      // Do not silently credit the owner as a team, or transfer credit to a
      // different author after removing the selected one.
      const fallback = select === team ? credit?.team : credit?.name || owner;
      select.value = people.find(({ id }) => id === previous)?.id
        || people.find(({ name }) => name.value.trim() === fallback)?.id || '';
    }
    notes.forEach((note) => note.update(people));
    refreshPreview();
  }

  function move(row, index) {
    people.splice(people.indexOf(row), 1);
    people.splice(index, 0, row);
    renderList();
    row.name.focus();
  }

  function renderList() {
    count.textContent = people.length;
    limit.max = people.length;
    list.replaceChildren(...people.map((row, index) => {
      const number = index + 1;
      row.name.setAttribute('aria-label', `Author ${number}`);
      row.equal.setAttribute('aria-label', `Equal contribution for author ${number}`);
      const handle = element('span', {
        className: 'pub-author-handle', text: `⠿ ${number}`,
        attributes: { draggable: 'true', title: 'Drag to reorder' },
        events: {
          dragstart(event) {
            dragged = row;
            event.dataTransfer.setData('application/x-publication-author', row.id);
            event.dataTransfer.effectAllowed = 'move';
          },
          dragend() { dragged = null; },
        },
      });
      return element('div', {
        className: 'pub-author-row',
        events: {
          dragover(event) { if (dragged) event.preventDefault(); },
          drop(event) {
            if (!dragged) return;
            event.preventDefault();
            move(dragged, index);
            dragged = null;
          },
        },
      }, handle, field(null, row.name),
      element('label', { className: 'pub-author-equal' }, row.equal, 'Equal contribution'),
      button('↑', () => move(row, index - 1), `Move author ${number} up`, !index),
      button('↓', () => move(row, index + 1), `Move author ${number} down`, number === people.length),
      button('×', () => {
        people.splice(index, 1);
        renderList();
        people[Math.min(index, people.length - 1)].name.focus();
      }, `Remove author ${number}`, people.length === 1));
    }));
    updateChoices();
  }

  function importNames(replace) {
    const names = paste.value.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean);
    if (!names.length) return paste.focus();
    const available = replace ? [...people] : [];
    const added = names.map((name) => {
      const index = available.findIndex((row) => row.name.value.trim() === name);
      return index < 0 ? person(name) : available.splice(index, 1)[0];
    });
    people = replace ? added : [...people, ...added];
    paste.value = '';
    bulk.open = false;
    renderList();
    added[0].name.focus();
  }

  function addNote(note) {
    const editor = authorNote(note, people, () => {
      notes.splice(notes.indexOf(editor), 1);
      editor.node.remove();
      refreshPreview();
    });
    notes.push(editor);
    noteList.append(editor.node);
    editor.update(people);
    refreshPreview();
  }

  function renderMode() {
    const isTeam = mode.value === 'team';
    settings.replaceChildren();
    if (isTeam) {
      if (!team.value && people[0].name.value.trim() !== owner) team.value = people[0].id;
      settings.append(
        field('Team', team), field('Contributor', member),
        field('Contribution label', role),
      );
    }
    if (!isTeam || limit.value) settings.append(field('Show first N before et al.', limit));
    teamHint.hidden = !isTeam;
    addNoteButton.hidden = isTeam;
    refreshPreview();
  }

  const addNoteButton = button('+ Add author note', () => addNote());
  const node = element('section', { className: 'pub-section pub-authors' },
    element('h3', { className: 'pub-section-title' }, 'Authors ', count),
    element('div', { className: 'pub-hint', text: `Keep the full list in paper order, including ${owner}.` }),
    list,
    element('div', { className: 'pub-author-actions' }, button('+ Add author', () => {
      people.push(person(''));
      renderList();
      people.at(-1).name.focus();
    }), bulk),
    element('div', { className: 'pub-grid pub-byline' }, field('Byline', mode), settings),
    teamHint, noteList, addNoteButton, preview,
  );
  mode.addEventListener('change', renderMode);
  node.addEventListener('input', ({ target }) => {
    if (list.contains(target) && target.type === 'text') updateChoices();
    else if (target !== paste) refreshPreview();
  });
  (record.authorNotes || []).forEach(addNote);
  renderList();
  renderMode();
  return { node, read };
}
