import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { publicationIconDirectory } from '../../src/data/publication-icons.js';
import {
  isRegularFile, localResourceFiles, publicationsPath, scanPublications, validatePublication,
} from './publications.mjs';

const managedFields = new Set([
  'id', 'type', 'title', 'year', 'venue', 'venueShort', 'topic', 'summary', 'logo', 'resources',
  'authors', 'firstAuthorCount', 'authorDisplayCount', 'authorNotes', 'authorCredit',
]);
const attachmentFormats = {
  pdf: (data) => data.subarray(0, 5).toString() === '%PDF-',
  code: (data) => /^PK(?:\x03\x04|\x05\x06|\x07\x08)/.test(data.subarray(0, 4).toString()),
  poster: (data) => data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
  bib: (data) => data.toString('utf8').trimStart().startsWith('@'),
};
const activeWrites = new Set();

function conflict(message) {
  throw Object.assign(new Error(message), { statusCode: 409 });
}

async function inspect(file) {
  return lstat(file, { bigint: true }).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
}

// The project root is trusted, but none of the directories below it may redirect writes.
async function safeDirectory(root, relative) {
  let directory = root;
  for (const part of relative.split('/').filter(Boolean)) {
    directory = path.join(directory, part);
    const stat = await inspect(directory);
    if (stat && !stat.isDirectory()) throw new Error(`Expected a real directory: ${part}`);
  }
  return directory;
}

async function readEntry(root, record) {
  const directory = path.join(publicationsPath(root), record.id);
  const digest = createHash('sha256').update(JSON.stringify(record));
  const files = {};
  const localResources = {};
  // Include local resources even when an external link currently takes precedence.
  for (const [key, name] of Object.entries({ manifest: 'publication.json', ...localResourceFiles })) {
    const stat = await inspect(path.join(directory, name));
    if (key !== 'manifest') files[key] = Boolean(stat?.isFile());
    // A URL may currently mask a local file. Preview it from the existing
    // source directory without changing the manifest or the production index.
    if (files[key] && record.resources?.[key]) {
      if (key === 'bib') {
        const text = (await readFile(path.join(directory, name), 'utf8')).trim();
        if (text.startsWith('@')) localResources.bib = text;
      } else {
        localResources[key] = `publications/${record.id}/${name}`;
      }
    }
    if (stat) digest.update(`${key}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs};`);
  }
  return { record, files, localResources, version: digest.digest('hex'), private: record.id.startsWith('private-') };
}

export async function readEditorCatalog(root) {
  await safeDirectory(root, 'publications');
  const siteFile = path.join(await safeDirectory(root, 'content'), 'site.json');
  if (!(await isRegularFile(siteFile))) throw new Error('Expected content/site.json.');
  const owner = JSON.parse(await readFile(siteFile, 'utf8')).owner?.publicationName;
  if (typeof owner !== 'string' || !owner.trim()) throw new Error('Set owner.publicationName in content/site.json first.');
  const icons = await safeDirectory(root, `public/${publicationIconDirectory}`);
  const logos = (await readdir(icons, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  })).filter((file) => file.isFile() && /^[\w][\w.+ -]*\.(?:svg|png|jpe?g|webp|avif|gif)$/i.test(file.name))
    .map((file) => file.name).sort();
  const { publications, records } = await scanPublications(root);
  const entries = await Promise.all(records.map((record) => readEntry(root, record)));
  return { publications, entries, logos, owner };
}

function validateRecord(record, catalog) {
  validatePublication(record);
  if (!record.authors.includes(catalog.owner)) throw new Error(`Authors must include ${catalog.owner}.`);
  if (record.topic != null && typeof record.topic !== 'string') throw new Error('Topic must be text.');
  if (record.logo?.trim() && !catalog.logos.includes(record.logo.trim())) {
    throw new Error('Choose an existing logo.');
  }
  for (const url of Object.values(record.resources || {})) {
    if (url && (!URL.canParse(url) || /\s/.test(url))) throw new Error('Invalid resource URL.');
  }
  if (record.id.length > 128 || /^(?:con|nul|prn|aux|com\d|lpt\d)$/i.test(record.id)) {
    throw new Error('Choose a shorter, non-reserved publication ID.');
  }
}

function validateFiles(removeFiles, uploads, resources) {
  if (!Array.isArray(removeFiles)) throw new Error('Invalid attachment removal list.');
  for (const key of [...removeFiles, ...Object.keys(uploads)]) {
    if (typeof key !== 'string' || !Object.hasOwn(localResourceFiles, key)) {
      throw new Error('Unknown attachment.');
    }
  }
  for (const [key, data] of Object.entries(uploads)) {
    if (removeFiles.includes(key) || resources?.[key]) {
      throw new Error(`Cannot combine an upload with a URL or removal for ${key}.`);
    }
    if (!Buffer.isBuffer(data) || !data.length) throw new Error(`Empty attachment: ${key}.`);
    if (!attachmentFormats[key](data)) throw new Error(`Invalid file format for ${localResourceFiles[key]}.`);
  }
}

async function prepareDraft(draft, source, record, removeFiles, uploads) {
  if (source) {
    // Preserve unrelated files, but never copy a link that could redirect a staged write.
    await cp(source, draft, {
      recursive: true,
      async filter(file) {
        const stat = await lstat(file);
        if (!stat.isFile() && !stat.isDirectory()) throw new Error('Remove symbolic links or special files before editing.');
        return true;
      },
    });
  }
  for (const key of removeFiles) {
    await rm(path.join(draft, localResourceFiles[key]), { force: true });
  }
  for (const [key, data] of Object.entries(uploads)) {
    await writeFile(path.join(draft, localResourceFiles[key]), data);
  }
  await writeFile(path.join(draft, 'publication.json'), `${JSON.stringify(record, null, 2)}\n`);
}

async function changePublication(root, { originalId, version, record, removeFiles = [] }, uploads, deleting) {
  const catalog = await readEditorCatalog(root);
  const current = catalog.entries.find((entry) => entry.record.id === originalId);
  if (deleting || originalId != null || version != null) {
    if (!current || current.version !== version) conflict('This paper changed on disk. Reload it before editing.');
  }
  const directory = publicationsPath(root);
  const source = current && path.join(directory, current.record.id);
  let target;
  if (!deleting) {
    validateRecord(record, catalog);
    validateFiles(removeFiles, uploads, record.resources);
    target = path.join(directory, record.id);
    if (target !== source && await inspect(target)) conflict('That publication ID is already in use.');
    await mkdir(directory, { recursive: true });
  }

  const backups = await safeDirectory(root, 'publication-backups');
  await mkdir(backups, { recursive: true });
  const draft = target && await mkdtemp(path.join(backups, '.editing-'));
  let backup;
  try {
    if (draft) {
      const extras = Object.entries(current?.record || {}).filter(([key]) => !managedFields.has(key));
      await prepareDraft(draft, source, { ...Object.fromEntries(extras), ...record }, removeFiles, uploads);
    }
    // Check again after copying potentially large attachments. Never overwrite a newer draft.
    if (target && target !== source && await inspect(target)) conflict('That publication ID is already in use.');
    if (source) {
      await safeDirectory(directory, originalId);
      if ((await readEntry(root, current.record)).version !== version) conflict('This paper changed while saving.');
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      backup = path.join(backups, `${timestamp}-${randomUUID()}-${originalId}`);
      await rename(source, backup);
    }
    let installed = false;
    try {
      if (draft) {
        await rename(draft, target);
        installed = true;
      }
      return await readEditorCatalog(root);
    } catch (error) {
      if (installed) await rename(target, draft);
      if (backup) await rename(backup, source);
      throw error;
    }
  } finally {
    if (draft) await rm(draft, { recursive: true, force: true });
  }
}

async function writeLocked(root, data, uploads, deleting) {
  const key = path.resolve(root);
  if (activeWrites.has(key)) conflict('Another publication is being saved. Try again.');
  activeWrites.add(key);
  try {
    return await changePublication(key, data, uploads, deleting);
  } finally {
    activeWrites.delete(key);
  }
}

export function saveEditorPublication(root, data, uploads = {}) {
  return writeLocked(root, data, uploads, false);
}

export function deleteEditorPublication(root, { originalId, version }) {
  return writeLocked(root, { originalId, version }, {}, true);
}
