import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPublicationIcon } from '../src/data/publication-icons.js';
import profile from '../content/profile.json' with { type: 'json' };

const icons = profile.publicationIcons;

test('a paper-specific logo takes priority over automatic venue matching', () => {
  assert.equal(getPublicationIcon({ logo: 'custom.svg', venueShort: 'ICML 2026' }, icons), 'assets/icons/custom.svg');
  assert.equal(getPublicationIcon({ logo: 'custom.svg', venueShort: 'Unknown' }), 'assets/icons/custom.svg');
  assert.equal(getPublicationIcon({ logo: ' custom.svg ' }, icons), 'assets/icons/custom.svg');
});

test('omitted, null, and empty logos preserve automatic matching', () => {
  for (const logo of [undefined, null, '', '  ']) {
    assert.equal(getPublicationIcon({ logo, venueShort: 'ICML 2026' }, icons), icons.ICML);
    assert.equal(getPublicationIcon({ logo, venueShort: 'Unknown' }, icons), null);
  }
});

test('publication icons match venues independently of publication category or review status', () => {
  for (const [paper, expected] of [
    [{ type: 'conference', venueShort: 'ICML 2026' }, icons.ICML],
    [{ type: 'preprint', venueShort: 'ICLR 2027 Under Review' }, icons.ICLR],
    [{ type: 'preprint', venue: 'Under Review at ICLR 2027' }, icons.ICLR],
    [{ type: 'preprint', venue: 'Under Review at ICML 2027' }, icons.ICML],
    [{ type: 'technical-report', venueShort: 'arXiv' }, icons.arXiv],
    [{ type: 'preprint', venue: 'arxiv 2610.12345' }, icons.arXiv],
  ]) {
    assert.equal(getPublicationIcon(paper, icons), expected);
  }
});

test('publication icons do not guess from paper titles, types, or partial venue names', () => {
  assert.equal(getPublicationIcon({ title: 'ICML example', type: 'preprint', venueShort: 'Other' }, icons), null);
  assert.equal(getPublicationIcon({ venueShort: 'NotICML' }, icons), null);
  assert.equal(getPublicationIcon({}, icons), null);
  assert.equal(getPublicationIcon({ venueShort: 'ICML' }), null);
  assert.equal(getPublicationIcon({ venueShort: 'A+B 2027' }, { 'A+B': 'example.svg' }), 'example.svg');
});

test('all configured publication SVG assets are local and present', () => {
  for (const icon of Object.values(icons)) {
    assert.match(icon, /^assets\/icons\/.+\.svg$/);
    const contents = readFileSync(new URL(`../public/${icon}`, import.meta.url), 'utf8');
    assert.match(contents, /<svg\b/);
  }
});
