import test from 'node:test';
import assert from 'node:assert/strict';
import { groupPublications } from '../src/data/publication-groups.js';

const owner = 'Example Owner';
const paper = (id, venueShort, extra = {}) => ({
  id, type: 'conference', authors: [owner], year: '2027', venueShort, ...extra,
});
const ids = (papers) => groupPublications(papers, owner)[0].publications.map(({ id }) => id);

test('equal author positions and years use the requested conference order', () => {
  assert.deepEqual(ids([
    paper('ijcai', 'IJCAI 2027'), paper('aaai', 'AAAI 2027'),
    paper('iclr', 'ICLR 2027'), paper('icml', 'ICML 2027'),
    paper('neurips', 'NeurIPS 2027'),
  ]), ['neurips', 'icml', 'iclr', 'aaai', 'ijcai']);
});

test('author position and year still take precedence over conference order', () => {
  assert.deepEqual(ids([
    paper('second-author', 'NeurIPS 2028', { authors: ['Coauthor', owner], year: '2028' }),
    paper('older', 'NeurIPS 2026', { year: '2026' }),
    paper('newer', 'IJCAI 2027'),
  ]), ['newer', 'older', 'second-author']);
});

test('venue order matches under-review papers case-insensitively and preserves remaining ties', () => {
  assert.deepEqual(ids([
    paper('unknown', 'Other', { type: 'preprint' }),
    paper('partial', 'NotICML', { type: 'preprint' }),
    paper('iclr', '', { type: 'preprint', venue: 'Under Review at iclr 2027' }),
    paper('icml-first', 'icml 2027 Under Review', { type: 'preprint' }),
    paper('icml-second', 'ICML 2027', { type: 'preprint' }),
  ]), ['icml-first', 'icml-second', 'iclr', 'unknown', 'partial']);
});
