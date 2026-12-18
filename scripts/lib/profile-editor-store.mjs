import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const activeWrites = new Set();
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function conflict(message) {
  throw Object.assign(new Error(message), { statusCode: 409 });
}

// Only the project root is trusted. Never follow a symlink to a profile, icon or backup.
async function directory(root, relative) {
  let dir = root;
  for (const part of relative.split('/')) {
    dir = path.join(dir, part);
    if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a real directory: ' + relative);
  }
  return dir;
}

async function readSource(root) {
  const file = path.join(await directory(root, 'content'), 'profile.json');
  if (!(await lstat(file)).isFile()) throw new Error('Expected a regular content/profile.json file.');
  return readFile(file, 'utf8');
}

async function readIcons(root) {
  const dir = await directory(root, 'public/assets/icons');
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((entry) =>
    entry.isFile() && /^\w[\w.+ -]*\.(?:svg|png|jpe?g|webp|avif|gif)$/i.test(entry.name)
  ).map((entry) => 'assets/icons/' + entry.name).sort();
}

function referencedLinks(internships) {
  const keys = new Set();
  for (const { hrefKey, details } of internships) {
    keys.add(hrefKey);
    for (const part of details.flat()) {
      if (typeof part !== 'string') keys.add(part.hrefKey);
    }
  }
  return keys;
}

function catalog({ services, internships, links }, icons) {
  const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  // Independent drafts can coexist, but a changed destination invalidates the internship preview.
  const destinations = Array.from(referencedLinks(internships), (key) => links[key]);
  const versions = { services: hash(services), internships: hash([internships, destinations]) };
  return { services, internships, links, versions, icons };
}

export async function readProfileCatalog(root) {
  const [source, icons] = await Promise.all([readSource(root), readIcons(root)]);
  return catalog(JSON.parse(source), icons);
}

function validateEntry(entry, fields, icons) {
  for (const field of fields) {
    if (!isText(entry?.[field])) throw new Error('Missing ' + field + '.');
  }
  if (!icons.includes(entry.icon)) throw new Error('Choose an existing local icon.');
}

function updateServices(profile, value, icons) {
  if (!Array.isArray(value?.academic) || !Array.isArray(value.teachingAssistants)) {
    throw new Error('Expected reviewer and teaching assistant lists.');
  }
  for (const entry of value.academic) {
    validateEntry(entry, ['organization'], icons);
    if (!Array.isArray(entry.years) || !entry.years.length ||
        !entry.years.every((year) => Number.isSafeInteger(year) && year > 0)) {
      throw new Error('Provide one or more positive integer years.');
    }
  }
  for (const entry of value.teachingAssistants) {
    validateEntry(entry, ['course', 'teacher'], icons);
    if (!Array.isArray(entry.semesters) || !entry.semesters.length ||
        !entry.semesters.every((term) => isText(term) && /^(Spring|Summer|Fall|Winter) \d{4}$/.test(term))) {
      throw new Error('Provide one or more semesters, e.g. Fall 2026.');
    }
  }
  profile.services.academic = value.academic;
  profile.services.teachingAssistants = value.teachingAssistants;
}

function updateInternships(profile, value, icons, additions) {
  if (!Array.isArray(value)) throw new Error('Expected an internship list.');
  for (const entry of value) {
    validateEntry(entry, ['name', 'period', 'hrefKey'], icons);
    if (!Array.isArray(entry.details)) throw new Error('Expected an internship details list.');
    for (const parts of entry.details) {
      if (!Array.isArray(parts) || !parts.length || !parts.every((part) =>
        isText(part) || (isObject(part) && isText(part.text) && isText(part.hrefKey))
      )) throw new Error('Each detail needs text or a linked text segment.');
    }
  }
  const keys = referencedLinks(value);
  for (const key of Object.keys(additions)) {
    if (Object.hasOwn(profile.links, key)) conflict('Link already exists. Reload before editing.');
    if (!keys.has(key) || !/^[a-zA-Z][\w-]*$/.test(key) || key in Object.prototype || key === 'prototype') {
      throw new Error('Only new, directly referenced internship links can be added.');
    }
    profile.links[key] = additions[key];
  }
  for (const key of keys) {
    const url = profile.links[key];
    if (!Object.hasOwn(profile.links, key) || !isText(url) || !/^https?:\/\/[^\s\\]+$/i.test(url) || !URL.canParse(url)) {
      throw new Error('Each internship link needs an HTTP or HTTPS URL.');
    }
  }
  profile.internships = value;
}

async function replaceSource(root, section, source, profile) {
  const backups = path.join(root, 'profile-backups');
  await mkdir(backups, { recursive: true });
  await directory(root, 'profile-backups');
  const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
  const backup = path.join(backups, id + '-' + section + '.json');
  const content = await directory(root, 'content');
  const draft = path.join(content, '.profile-' + id + '.tmp');
  // Keep the existing compact formatting of single-year reviewer lists.
  const text = JSON.stringify(profile, null, 2).replace(/"years": \[\s+(\d+)\s+\]/g, '"years": [$1]') + '\n';
  await writeFile(backup, source, { flag: 'wx' });
  try {
    await writeFile(draft, text, { flag: 'wx' });
    if (await readSource(root) !== source) conflict('The profile changed while saving. Reload before editing.');
    await rename(draft, path.join(content, 'profile.json'));
  } finally {
    await rm(draft, { force: true });
  }
}

export async function saveProfileSection(root, { section, value, links = {}, version }) {
  if (section !== 'services' && section !== 'internships') throw new Error('Unknown profile section.');
  if (!isObject(links) || (section === 'services' && Object.keys(links).length)) {
    throw new Error('Only internship edits may add links.');
  }
  const key = path.resolve(root);
  if (activeWrites.has(key)) conflict('Another profile edit is being saved. Try again.');
  activeWrites.add(key);
  try {
    const [source, icons] = await Promise.all([readSource(key), readIcons(key)]);
    const profile = JSON.parse(source);
    if (catalog(profile, icons).versions[section] !== version) {
      conflict('This section changed on disk. Reload before editing.');
    }
    if (section === 'services') updateServices(profile, value, icons);
    else updateInternships(profile, value, icons, links);
    const next = catalog(profile, icons);
    await replaceSource(key, section, source, profile);
    return next;
  } finally {
    activeWrites.delete(key);
  }
}
