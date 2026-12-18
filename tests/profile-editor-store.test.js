import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { readProfileCatalog, saveProfileSection } from '../scripts/lib/profile-editor-store.mjs';
import { publicationsPlugin } from '../scripts/lib/publications-vite.mjs';

const icon = 'assets/icons/example.svg';
const reviewer = { organization: 'CONF', years: [2026], icon };
const course = { course: 'Algorithms', teacher: 'Example Teacher', semesters: ['Fall 2026'], icon };
const internship = {
  name: 'Example', period: '2026', hrefKey: 'company', icon,
  details: [['Worked on ', { text: 'a project', hrefKey: 'project' }, '.']],
};
const profile = {
  services: { academic: [reviewer], teachingAssistants: [course], custom: true },
  internships: [internship],
  links: { company: 'https://example.com/', project: 'https://example.com/project', other: 'https://example.org/' },
  skills: [{ name: 'Other data' }],
};

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'profile-editor-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'content/profile.json');
  const backups = path.join(root, 'profile-backups');
  const icons = path.join(root, 'public/assets/icons');
  await mkdir(path.dirname(file));
  await mkdir(icons, { recursive: true });
  await writeFile(file, JSON.stringify(profile));
  await writeFile(path.join(icons, 'example.svg'), '<svg/>');
  await writeFile(path.join(icons, 'ignore.txt'), 'not an icon');
  await symlink(file, path.join(icons, 'linked.svg'));
  const catalog = await readProfileCatalog(root);
  const save = (section, value, links) =>
    saveProfileSection(root, { section, value, version: catalog.versions[section], links });
  return { root, file, backups, catalog, save };
}

test('profile API only accepts same-origin local submissions, without attachments or DELETE', async (t) => {
  const { root, file, catalog } = await fixture(t);
  const server = await createServer({
    root, configFile: false, plugins: [publicationsPlugin(root)], logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, watch: null },
  });
  t.after(() => server.close());
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const url = origin + '/__local/profile';
  const headers = { origin, 'X-Profile-Editor': '1' };
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(url, { headers: { origin, 'X-Publication-Editor': '1' } })).status, 403);
  const current = await fetch(url, { headers });
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json(), catalog);
  const value = { ...catalog.services, academic: [] };
  const body = new FormData();
  body.set('change', JSON.stringify({ section: 'services', value, version: catalog.versions.services }));
  for (const invalid of [{ origin: 'https://example.org' }, { 'x-forwarded-for': '192.0.2.1' }]) {
    const response = await fetch(url, { method: 'POST', headers: { ...headers, ...invalid }, body });
    assert.equal(response.status, 403);
  }
  assert.equal((await fetch(url, { method: 'DELETE', headers, body })).status, 405);
  body.set('pdf', new Blob(['%PDF-1.7']), 'example.pdf');
  assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 400);
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(profile));
  body.delete('pdf');
  const saved = await fetch(url, { method: 'POST', headers, body });
  const data = await saved.json();
  assert.equal(saved.status, 200, data.error);
  assert.deepEqual(data.services, value);
  assert.deepEqual(data, await readProfileCatalog(root));
  assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 409);
});

test('catalog is read-only; submitting independent drafts preserves other data and backs up each version', async (t) => {
  const { root, file, backups, catalog, save } = await fixture(t);
  assert.deepEqual(catalog.icons, [icon]);
  assert.deepEqual(catalog.services, profile.services);
  assert.deepEqual(catalog.internships, profile.internships);
  assert.deepEqual(catalog.links, profile.links);
  assert.deepEqual((await readdir(root)).sort(), ['content', 'public']);

  const services = { academic: [{ ...reviewer, years: [2026, 2027] }], teachingAssistants: [] };
  const first = await save('services', services);
  assert.notEqual(first.versions.services, catalog.versions.services);
  assert.equal(first.versions.internships, catalog.versions.internships);
  const intermediate = await readFile(file, 'utf8');
  assert.deepEqual(JSON.parse(intermediate), { ...profile, services: { ...services, custom: true } });

  const internships = [internship, { ...internship, name: 'Second', hrefKey: 'second', details: [['Research.']] }];
  const links = { second: 'https://example.org/second' };
  const next = await save('internships', internships, links);
  assert.notEqual(next.versions.internships, catalog.versions.internships);
  assert.deepEqual(next, await readProfileCatalog(root));
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    ...JSON.parse(intermediate), internships, links: { ...profile.links, ...links },
  });
  const names = await readdir(backups);
  assert.equal(names.length, 2);
  for (const [section, source] of [['services', JSON.stringify(profile)], ['internships', intermediate]]) {
    const name = names.find((item) => item.endsWith('-' + section + '.json'));
    assert.equal(await readFile(path.join(backups, name), 'utf8'), source);
  }
  assert.deepEqual(await readdir(path.dirname(file)), ['profile.json']);
});

test('detects simultaneous writes, stale versions and changes to referenced links only', async (t) => {
  const { root, file, save, catalog } = await fixture(t);
  const conflict = { statusCode: 409 };
  const changed = { ...profile.services, academic: [] };
  const first = save('services', changed);
  await assert.rejects(save('internships', []), conflict);
  await first;
  await assert.rejects(save('services', profile.services), conflict);
  const updated = JSON.parse(await readFile(file, 'utf8'));
  updated.links.other = 'https://example.org/unrelated';
  await writeFile(file, JSON.stringify(updated));
  assert.equal((await readProfileCatalog(root)).versions.internships, catalog.versions.internships);
  updated.links.project = 'https://example.org/new-project';
  await writeFile(file, JSON.stringify(updated));
  await assert.rejects(save('internships', []), conflict);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), updated);
});

test('rejects invalid services, unsafe icons and out-of-scope edits before writing anything', async (t) => {
  const { root, file, save } = await fixture(t);
  const { services } = profile;
  await assert.rejects(save('links', {}), /section/);
  await assert.rejects(save('services', services, { extra: 'https://example.com' }), /links/);
  for (const years of [[], [0], [-1], ['2026'], [2026.5]]) {
    await assert.rejects(save('services', { ...services, academic: [{ ...reviewer, years }] }), /years/);
  }
  for (const icon of ['assets/icons/linked.svg', 'assets/icons/../example.svg', 'assets/icons/missing.svg']) {
    await assert.rejects(save('services', { ...services, academic: [{ ...reviewer, icon }] }), /icon/);
  }
  for (const semesters of [[], ['2026'], ['Fall'], ['Summer 24']]) {
    await assert.rejects(save('services', {
      ...services, teachingAssistants: [{ ...course, semesters }],
    }), /semesters/);
  }
  await assert.rejects(save('services', {
    ...services, teachingAssistants: [{ ...course, teacher: '  ' }],
  }), /teacher/);
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(profile));
  assert.deepEqual((await readdir(root)).sort(), ['content', 'public']);
});

test('internship links cannot replace existing destinations, inject unrelated links or break rich details', async (t) => {
  const { file, save } = await fixture(t);
  const entry = { ...internship, hrefKey: 'newCompany' };
  await assert.rejects(save('internships', [entry]), /URL/);
  await assert.rejects(save('internships', [internship], { company: 'https://example.org' }), /exists/);
  await assert.rejects(save('internships', [internship], { extra: 'https://example.org' }), /referenced/);
  for (const url of ['javascript:alert(1)', 'https://', '//example.org', 'https://example.org/a b']) {
    await assert.rejects(save('internships', [entry], { newCompany: url }), /URL/);
  }
  for (const details of [['not nested'], [[]], [[null]], [[{ text: 'missing key' }]]]) {
    await assert.rejects(save('internships', [{ ...internship, details }]), /detail/);
  }
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(profile));
  const details = [[{ text: 'New project', hrefKey: 'newProject' }]];
  const added = await save('internships', [{ ...internship, details }], { newProject: 'https://example.net' });
  assert.deepEqual(added.internships[0].details, details);
  assert.equal(added.links.newProject, 'https://example.net');
});

test('refuses symlinked backups, profiles and icon directories without losing the source', async (t) => {
  const { root, file, backups, save } = await fixture(t);
  await symlink(path.dirname(file), backups);
  await assert.rejects(save('internships', []), /directory/);
  assert.deepEqual(await readdir(path.dirname(file)), ['profile.json']);
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(profile));
  const original = path.join(root, 'original.json');
  await rename(file, original);
  await symlink(original, file);
  await assert.rejects(readProfileCatalog(root), /regular/);
  await rename(original, file);
  const assets = path.join(root, 'public/assets');
  await rename(assets, path.join(root, 'saved-assets'));
  await symlink(path.join(root, 'saved-assets'), assets);
  await assert.rejects(readProfileCatalog(root), /directory/);
});
