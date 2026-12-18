import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { publicationsPlugin } from '../scripts/lib/publications-vite.mjs';
import {
  deleteEditorPublication, readEditorCatalog, saveEditorPublication,
} from '../scripts/lib/publication-editor-store.mjs';

const owner = 'Example Author';
const paper = {
  id: 'example', type: 'conference', title: 'A paper', authors: [owner, 'Coauthor'],
  venue: 'Example Conference, 2026.', venueShort: 'CONF 2026', year: '2026',
};
const attachments = {
  pdf: Buffer.from('%PDF-1.7'), code: Buffer.from('PK\x03\x04'),
  bib: Buffer.from('@misc{example}'), poster: Buffer.from('89504e470d0a1a0a', 'hex'),
};

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'publication-editor-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'content'));
  await writeFile(path.join(root, 'content/site.json'), JSON.stringify({ owner: { publicationName: owner } }));
  const icons = path.join(root, 'public/assets/icons');
  await mkdir(icons, { recursive: true });
  await writeFile(path.join(icons, 'example.svg'), '<svg/>');
  await writeFile(path.join(icons, 'ignore.txt'), 'not a logo');
  return root;
}

test('local editor API accepts same-origin form uploads and rejects non-local or unverified requests', async (t) => {
  const root = await fixture(t);
  const server = await createServer({
    root, configFile: false, plugins: [publicationsPlugin(root)], logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const url = `${origin}/__local/publications`;
  const headers = { origin, 'X-Publication-Editor': '1' };
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(url, { headers })).status, 200);
  const body = new FormData();
  body.set('change', JSON.stringify({ record: paper, originalId: null, version: null }));
  body.set('pdf', new Blob([attachments.pdf]), 'original-file-name.pdf');
  for (const invalid of [{ origin: 'https://example.org' }, { 'x-forwarded-for': '192.0.2.1' }]) {
    const response = await fetch(url, { method: 'POST', headers: { ...headers, ...invalid }, body });
    assert.equal(response.status, 403);
  }
  const saved = await fetch(url, { method: 'POST', headers, body });
  const data = await saved.json();
  assert.equal(saved.status, 200, data.error);
  assert.equal(data.entries[0].files.pdf, true);
  assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 409);
  const deletion = new FormData();
  deletion.set('change', JSON.stringify({ originalId: paper.id, version: data.entries[0].version }));
  const removed = await fetch(url, { method: 'DELETE', headers, body: deletion });
  assert.deepEqual((await removed.json()).entries, []);
});

test('create, replace resources, rename to private and delete retain recoverable backups', async (t) => {
  const root = await fixture(t);
  const record = { ...paper, logo: 'example.svg', firstAuthorCount: 2, extra: { external: true } };
  const created = await saveEditorPublication(root, { record }, attachments);
  assert.equal(created.owner, owner);
  assert.deepEqual(created.logos, ['example.svg']);
  assert.deepEqual(created.entries[0].files, { pdf: true, code: true, bib: true, poster: true });
  assert.equal(created.publications[0].resources.bib, '@misc{example}');
  assert.equal(created.publications[0].resources.pdf, 'assets/publications/example/paper.pdf');
  await writeFile(path.join(root, 'publications/example/notes.txt'), 'preserve this');

  const next = {
    ...paper, id: 'private-report', type: 'technical-report', authors: ['Team', owner],
    authorCredit: { team: 'Team', role: 'One of the Core Contributors', name: owner },
    resources: { code: 'https://example.com/code' },
  };
  const updated = await saveEditorPublication(root, {
    originalId: paper.id, version: created.entries[0].version, record: next, removeFiles: ['code'],
  }, { pdf: Buffer.from('%PDF-2.0') });
  assert.equal(updated.entries[0].private, true);
  assert.deepEqual(updated.entries[0].files, { pdf: true, code: false, bib: true, poster: true });
  assert.deepEqual(updated.entries[0].record.extra, record.extra);
  assert.deepEqual(updated.entries[0].record.authorCredit, next.authorCredit);
  assert.equal(updated.publications[0].resources.code, next.resources.code);
  assert.equal(updated.publications[0].resources.bib, '@misc{example}');
  assert.equal(await readFile(path.join(root, 'publications/private-report/notes.txt'), 'utf8'), 'preserve this');

  const deleted = await deleteEditorPublication(root, {
    originalId: next.id, version: updated.entries[0].version,
  });
  assert.deepEqual(deleted.entries, []);
  const backups = path.join(root, 'publication-backups');
  const names = await readdir(backups);
  assert.equal(names.length, 2);
  for (const [id, version] of [['example', '%PDF-1.7'], ['private-report', '%PDF-2.0']]) {
    const backup = names.find((name) => name.endsWith(`-${id}`));
    assert.equal(await readFile(path.join(backups, backup, 'paper.pdf'), 'utf8'), version);
  }
});

test('inline updates reject conflicts and never silently replace a newer manifest or attachment', async (t) => {
  const root = await fixture(t);
  const created = await saveEditorPublication(root, { record: paper });
  const edit = { originalId: paper.id, version: created.entries[0].version, record: { ...paper, title: 'B' } };
  const updated = await saveEditorPublication(root, edit);
  assert.equal(updated.publications[0].title, 'B');
  await assert.rejects(deleteEditorPublication(root, edit), { statusCode: 409 });
  await assert.rejects(saveEditorPublication(root, { record: paper }), { statusCode: 409 });
  const changed = { ...edit, version: updated.entries[0].version };
  await writeFile(path.join(root, 'publications/example/paper.pdf'), '%PDF-manual edit');
  await assert.rejects(saveEditorPublication(root, changed), { statusCode: 409 });
  assert.equal((await readEditorCatalog(root)).publications[0].title, 'B');
});

test('malformed papers and unsafe file operations are rejected before writing', async (t) => {
  const root = await fixture(t);
  for (const fields of [
    { authors: ['Other'] }, { firstAuthorCount: 8 }, { id: '../escape' }, { id: 'con' },
    { logo: 'missing.svg' }, { resources: { pdf: 'file:///tmp/paper' } },
    { authorCredit: { team: 'Not an author', role: 'Lead', name: owner } },
  ]) {
    await assert.rejects(saveEditorPublication(root, { record: { ...paper, ...fields } }));
  }
  for (const key of ['pdf', 'bib', 'code', 'poster', '../other', 'constructor']) {
    await assert.rejects(saveEditorPublication(root, { record: paper }, { [key]: Buffer.from('bad data') }));
  }
  await assert.rejects(saveEditorPublication(root, { record: paper, removeFiles: ['../other'] }));
  await assert.rejects(deleteEditorPublication(root, { originalId: '../escape' }));
  assert.deepEqual((await readEditorCatalog(root)).publications, []);
});

test('neither existing symlinks nor a redirected backup directory can become write targets', async (t) => {
  const root = await fixture(t);
  const { entries } = await saveEditorPublication(root, { record: paper });
  const update = { originalId: paper.id, version: entries[0].version, record: paper };
  const outside = path.join(root, 'outside');
  await writeFile(outside, 'unchanged');
  await symlink(outside, path.join(root, 'publications/example/extra'));
  await assert.rejects(saveEditorPublication(root, update, attachments), /symbolic links/);
  assert.equal(await readFile(outside, 'utf8'), 'unchanged');
  await rm(path.join(root, 'publication-backups'), { recursive: true });
  await symlink(path.join(root, 'content'), path.join(root, 'publication-backups'));
  await assert.rejects(deleteEditorPublication(root, update), /real directory/);
  assert.deepEqual(await readdir(path.join(root, 'content')), ['site.json']);
  assert.equal((await readEditorCatalog(root)).publications.length, 1);
});

test('if removing a URL would expose an invalid local bibliography, the previous paper is restored', async (t) => {
  const root = await fixture(t);
  const original = { ...paper, resources: { bib: 'https://example.com/entry.bib' } };
  await saveEditorPublication(root, { record: original });
  await writeFile(path.join(root, 'publications/example/citation.bib'), 'not BibTeX');
  const { entries } = await readEditorCatalog(root);
  await assert.rejects(saveEditorPublication(root, {
    originalId: paper.id, version: entries[0].version, record: paper,
  }), /Invalid BibTeX/);
  assert.equal((await readEditorCatalog(root)).publications[0].resources.bib, original.resources.bib);
  assert.deepEqual(await readdir(path.join(root, 'publication-backups')), []);
});
