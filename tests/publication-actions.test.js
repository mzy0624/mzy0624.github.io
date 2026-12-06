import test from 'node:test';
import assert from 'node:assert/strict';
import { renderAnswerBlocks } from '../src/components/answers.js';

// Minimal DOM construction surface for the renderer; no browser dependency.
function installDom(t) {
  class TestNode {
    constructor(tag = '', text = '') {
      this.tagName = tag;
      this.childNodes = [];
      this.dataset = {};
      this.attributes = {};
      this.className = '';
      this.text = text;
    }
    append(...nodes) { this.childNodes.push(...nodes); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener() {}
    get textContent() { return this.text + this.childNodes.map((node) => node.textContent).join(''); }
    set textContent(value) { this.text = String(value); this.childNodes = []; }
  }
  const previousNode = Object.getOwnPropertyDescriptor(globalThis, 'Node');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'Node', { configurable: true, value: TestNode });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: (tag) => new TestNode(tag),
    createTextNode: (text) => new TestNode('', text),
  } });
  t.after(() => {
    if (previousNode) Object.defineProperty(globalThis, 'Node', previousNode);
    else delete globalThis.Node;
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
  });
}

function findClass(node, name) {
  if (node.className.split(/\s+/).includes(name)) return node;
  return node.childNodes.map((child) => findClass(child, name)).find(Boolean);
}

function renderPaper(resources, summary = 'TBD') {
  const [block] = renderAnswerBlocks([{ type: 'publications' }], {
    publicationName: 'Example Owner',
    publications: [{
      id: 'example', type: 'conference', title: 'Example Paper', year: '2027',
      authors: ['Example Owner'], venue: 'Example Conference 2027', venueShort: 'CONF 2027',
      summary, resources,
    }],
  });
  return findClass(block, 'publication-entry');
}

function actions(resources, summary = 'TBD') {
  return findClass(renderPaper(resources, summary), 'paper-actions').childNodes;
}

test('venue and action rows share a full-width container outside the title and author header', (t) => {
  installDom(t);
  const paper = renderPaper({});
  const header = findClass(paper, 'publication-header');
  const details = findClass(paper, 'publication-details');
  assert.deepEqual(paper.childNodes, [header, details]);
  assert.deepEqual(details.childNodes.map(({ className }) => className), ['publication-venue', 'paper-actions']);
  assert.equal(findClass(header, 'publication-venue'), undefined);
  assert.ok(findClass(header, 'publication-title'));
  assert.ok(findClass(header, 'publication-authors'));
});

test('venue action is first, followed by the unchanged resource order', (t) => {
  installDom(t);
  const nodes = actions({
    official: 'https://example.com/official', pdf: 'https://example.com/paper.pdf',
    code: 'https://example.com/code', poster: 'https://example.com/poster', bib: '@misc{example}',
  });
  assert.deepEqual(nodes.map((node) => node.className === 'publication-tldr-control'
    ? node.childNodes[0].textContent : node.textContent), [
    'CONF 2027', 'TL;DR', 'PDF', 'Code', 'Poster', 'Copy Bib',
  ]);
  assert.equal(nodes[0].tagName, 'a');
  assert.equal(nodes[0].attributes.href, 'https://example.com/official');
  assert.equal(nodes[0].attributes.target, '_blank');
});

test('missing, null, or empty official URLs leave a visible inactive first button', (t) => {
  installDom(t);
  for (const resources of [{}, { official: null }, { official: '' }]) {
    const nodes = actions(resources);
    const [venue] = nodes;
    assert.equal(venue.textContent, 'CONF 2027');
    assert.equal(venue.tagName, 'button');
    assert.equal(venue.attributes.type, 'button');
    assert.ok(Object.hasOwn(venue.attributes, 'disabled'));
    assert.equal(venue.attributes.href, undefined);
    assert.equal(nodes[1].className, 'publication-tldr-control');
  }
});

test('a paper with no links or summary still displays its inactive venue button', (t) => {
  installDom(t);
  const nodes = actions({}, null);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].textContent, 'CONF 2027');
  assert.ok(Object.hasOwn(nodes[0].attributes, 'disabled'));
});
