import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';
import { createPublicationChanges } from '../src/dev/publication-changes.js';
import { createPublicationPreview } from '../src/dev/publication-preview.js';

test('preview edits, additions and deletions are independent and disappear on a fresh page', async () => {
  const first = { id: 'first', title: 'Original', resources: {} };
  const other = { id: 'other', title: 'Other', resources: {} };
  const catalog = {
    publications: [first, other],
    entries: [first, other].map((record) => ({ record, files: {}, version: 'v1' })),
  };
  const changes = createPublicationChanges();
  const edit = { originalId: first.id, record: { ...first, id: 'renamed', title: 'Preview' } };
  const staged = await changes.stage(catalog, catalog.entries[0], edit);
  await changes.stage(catalog, null, { originalId: null, record: { id: 'added', title: 'New' } });
  const removal = await changes.stage(catalog, catalog.entries[1], { originalId: other.id });
  const titles = (view) => view.publications(catalog).map((paper) => paper.title);
  assert.deepEqual(titles(changes), ['New', 'Preview']);
  assert.deepEqual(titles(createPublicationChanges()), ['Original', 'Other']);
  changes.discard(removal);
  assert.deepEqual(titles(changes), ['New', 'Other', 'Preview']);
  changes.discard(staged);
  assert.deepEqual(titles(changes), ['New', 'Original', 'Other']);
});

test('preview ID conflicts are rejected and replacing a preview releases the previous attachment', async () => {
  const catalog = { publications: [], entries: [] };
  const changes = createPublicationChanges();
  const edit = { originalId: null, record: { id: 'example' } };
  const item = await changes.stage(catalog, null, edit, { pdf: new Blob(['%PDF-1.7']) });
  const url = item.preview.publication.resources.pdf;
  await assert.rejects(changes.stage(catalog, null, edit), /Another draft/);
  assert.ok(resolveObjectURL(url));
  await changes.stage(catalog, null, edit, {}, item);
  assert.equal(resolveObjectURL(url), undefined);
  assert.equal(changes.pending.size, 1);
});

test('previewing a rename retains existing attachment paths, respects removals and clears URLs', async () => {
  const files = { pdf: true, code: true, poster: true, bib: true };
  const original = { id: 'old', resources: { official: 'https://example.com', code: 'https://example.com/code' } };
  const entry = { files, record: original, localResources: { code: 'assets/publications/old/code.zip' } };
  const publication = { resources: {
    ...original.resources, pdf: 'assets/publications/old/paper.pdf',
    poster: 'assets/publications/old/poster.png', bib: '@misc{old}',
  } };
  const record = { id: 'private-next', resources: { bib: 'https://example.com/citation' } };
  const preview = await createPublicationPreview(entry, publication, { record, removeFiles: ['poster'] });
  assert.deepEqual(preview.publication, { id: record.id, resources: {
    official: null, pdf: publication.resources.pdf, code: entry.localResources.code,
    poster: null, bib: record.resources.bib,
  } });
  assert.deepEqual(record.resources, { bib: 'https://example.com/citation' });
  assert.equal(publication.resources.code, original.resources.code);
});

test('new attachments stay in memory until disposal; BibTeX is available to Copy Bib', async () => {
  const record = { id: 'new', resources: {} };
  const uploads = {
    pdf: new Blob(['%PDF-1.7']), code: new Blob(['PK']), poster: new Blob(['PNG']),
    bib: new Blob(['  @misc{new}\n']),
  };
  const { publication: { resources }, dispose } = await createPublicationPreview(null, null, { record }, uploads);
  assert.equal(resources.bib, '@misc{new}');
  assert.equal(await resolveObjectURL(resources.pdf).text(), '%PDF-1.7');
  assert.equal(resolveObjectURL(resources.code).type, 'application/zip');
  assert.equal(resolveObjectURL(resources.poster).type, 'image/png');
  assert.deepEqual(record.resources, {});
  dispose();
  for (const key of ['pdf', 'code', 'poster']) assert.equal(resolveObjectURL(resources[key]), undefined);
});

test('a failed preview releases its URLs and never reuses a cleared external BibTeX link', async (t) => {
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const change = { record: { id: 'example' } };
  await assert.rejects(createPublicationPreview(null, null, change, {
    pdf: new Blob(['%PDF-1.7']), bib: new Blob(['invalid']),
  }), /BibTeX/);
  assert.equal(revoke.mock.callCount(), 1);
  const entry = { files: { bib: true }, record: { resources: { bib: 'https://example.com/file' } } };
  await assert.rejects(createPublicationPreview(entry, entry.record, change), /local bib/);
});
