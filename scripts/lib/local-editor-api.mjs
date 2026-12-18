import { localResourceFiles } from './publications.mjs';
import { readProfileCatalog, saveProfileSection } from './profile-editor-store.mjs';
import {
  deleteEditorPublication, readEditorCatalog, saveEditorPublication,
} from './publication-editor-store.mjs';

const maxBytes = 98 * 1024 * 1024;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// Hostname alone does not establish that the client is on this machine.
function isLocalRequest(req, header) {
  const { socket, headers } = req;
  if (!loopback.has(socket.remoteAddress)) return false;
  const scheme = socket.encrypted ? 'https:' : 'http:';
  const validHost = ['localhost', '127.0.0.1', '[::1]'].some((host) =>
    headers.host === new URL(`${scheme}//${host}:${socket.localPort}`).host);
  if (!validHost || headers[header] !== '1') return false;
  if (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin') return false;
  if (headers.forwarded || headers['x-forwarded-for'] || headers['x-forwarded-host']) return false;
  return (req.method === 'GET' && !headers.origin) || headers.origin === `${scheme}//${headers.host}`;
}

async function readChanges(req, profile) {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.startsWith('multipart/form-data;')) throw new Error('Expected a form upload.');
  const size = Number(req.headers['content-length']);
  if (profile && size > 1024 * 1024) throw new Error('Profile changes must be under 1 MiB.');
  if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) {
    throw new Error('Choose files totaling no more than 96 MiB.');
  }
  const body = new Response(req, { headers: { 'content-type': contentType } });
  const fields = await body.formData();
  const change = JSON.parse(fields.get('change'));
  const uploads = {};
  for (const [key, file] of fields) {
    if (key === 'change') continue;
    if (profile || !Object.hasOwn(localResourceFiles, key) || typeof file === 'string' || uploads[key]) {
      throw new Error('Unexpected or duplicate attachment.');
    }
    uploads[key] = Buffer.from(await file.arrayBuffer());
  }
  return { change, uploads };
}

export function installLocalEditorApi(server, root, onPublicationsChange) {
  server.middlewares.use(async (req, res, next) => {
    const pathname = req.url?.split('?')[0];
    const profile = pathname === '/__local/profile';
    if (!profile && pathname !== '/__local/publications') return next();
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    const header = profile ? 'x-profile-editor' : 'x-publication-editor';
    if (!isLocalRequest(req, header)) return reply(403, { error: 'Local access only.' });
    try {
      if (req.method === 'GET') return reply(200, await (profile ? readProfileCatalog : readEditorCatalog)(root));
      if (req.method !== 'POST' && (profile || req.method !== 'DELETE')) {
        return reply(405, { error: 'Unsupported method.' });
      }
      const { change, uploads } = await readChanges(req, profile);
      if (profile) return reply(200, await saveProfileSection(root, change));
      const catalog = req.method === 'DELETE'
        ? await deleteEditorPublication(root, change)
        : await saveEditorPublication(root, change, uploads);
      onPublicationsChange();
      reply(200, catalog);
    } catch (error) {
      reply(error.statusCode || 400, { error: error.message });
    }
  });
}
