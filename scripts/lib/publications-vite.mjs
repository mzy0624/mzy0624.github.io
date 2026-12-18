import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { generatedCatalogPath, projectRoot, publicationsPath, scanPublications } from './publications.mjs';
import { installLocalEditorApi } from './local-editor-api.mjs';

const contentTypes = {
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.png': 'image/png', '.bib': 'text/plain; charset=utf-8',
};

export function publicationsPlugin(root = projectRoot) {
  const catalogPath = generatedCatalogPath(root);
  const sourceRoot = publicationsPath(root);
  let production = false;
  let buildCatalog;

  return {
    name: 'directory-publications',
    enforce: 'pre',
    configResolved(config) {
      production = config.command === 'build';
    },
    async buildStart() {
      if (production) buildCatalog = await scanPublications(root, { includeIgnored: false });
    },
    resolveId(source, importer) {
      const cleanSource = source.split('?')[0];
      if (cleanSource === '/src/data/publications.generated.json') return catalogPath;
      const resolved = path.resolve(importer ? path.dirname(importer.split('?')[0]) : root, cleanSource);
      if (resolved === catalogPath) return catalogPath;
    },
    async load(id) {
      if (id.split('?')[0] !== catalogPath) return;
      // Never trust a cached local index for production. This also keeps a
      // simultaneous dev server and build from sharing private metadata.
      const catalog = production ? buildCatalog : await scanPublications(root);
      return JSON.stringify(catalog.publications);
    },
    configureServer(server) {
      server.watcher.add(sourceRoot);
      let timer;
      const notify = () => {
        const module = server.moduleGraph.getModuleById(catalogPath);
        if (module) server.moduleGraph.invalidateModule(module);
        clearTimeout(timer);
        timer = setTimeout(() => {
          server.ws.send({ type: 'custom', event: 'publications:changed' });
        }, 180);
      };
      installLocalEditorApi(server, root, notify);
      // Swapping publications/ with another directory can emit only a root
      // addDir event, with no changes reported for the files inside it.
      const events = ['add', 'change', 'unlink', 'addDir', 'unlinkDir'];
      const reload = (filename) => {
        if (filename === sourceRoot || filename.startsWith(`${sourceRoot}${path.sep}`)) notify();
      };
      for (const event of events) server.watcher.on(event, reload);
      server.httpServer?.once('close', () => {
        clearTimeout(timer);
        for (const event of events) server.watcher.off(event, reload);
      });
      server.middlewares.use(async (request, response, next) => {
        let pathname;
        try {
          pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\//, '');
        } catch {
          return next();
        }
        if (!pathname.startsWith('assets/publications/')) return next();
        try {
          const catalog = await scanPublications(root);
          const asset = catalog.assets.find(({ url }) => url === pathname);
          if (!asset) {
            response.statusCode = 404;
            response.end('Publication resource not found');
            return;
          }
          if (!['GET', 'HEAD'].includes(request.method)) {
            response.statusCode = 405;
            response.end();
            return;
          }
          response.setHeader('Content-Type', contentTypes[path.extname(asset.filePath)] || 'application/octet-stream');
          if (request.method === 'HEAD') return response.end();
          createReadStream(asset.filePath).on('error', () => {
            response.statusCode = 404;
            response.end();
          }).pipe(response);
        } catch (error) {
          next(error);
        }
      });
    },
    async generateBundle() {
      for (const asset of buildCatalog?.assets || []) {
        this.emitFile({ type: 'asset', fileName: asset.url, source: await readFile(asset.filePath) });
      }
    },
  };
}
