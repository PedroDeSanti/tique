/**
 * The dev server's API (`vite dev` and the browser tests only; a production build has none):
 *
 * - `GET /api/fontpack`: `packages/render/data/fontpack.json` when it was extracted, else 404.
 *   It holds Samsung glyphs, so it is served from disk and never bundled.
 * - `GET /api/stock`: the catalogue, `[{ id, appId, name }]`.
 * - `GET /api/stock/:id`: stock face `id`'s `.bin`, from `corpus/stock`, the cache or Samsung.
 *
 * @module
 */

import { existsSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';

import { parseStockId, stockStore, type StockDirs } from './stock.ts';

/** Where the API reads from. */
export interface DevApiOptions {
  /** The font pack file. */
  readonly fontPack: string;
  readonly stock: StockDirs;
}

function send(res: ServerResponse, status: number, type: string, body: string | Uint8Array) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/** The Vite plugin that serves the dev API. */
export function devApi(options: DevApiOptions): Plugin {
  const store = stockStore(options.stock);
  return {
    name: 'fit3-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        const path = (req.url ?? '/').split('?')[0]!;
        const fail = (e: unknown) =>
          send(res, 502, 'text/plain', e instanceof Error ? e.message : String(e));
        if (path === '/fontpack') {
          if (!existsSync(options.fontPack)) return send(res, 404, 'text/plain', 'no font pack');
          return send(res, 200, 'application/json', readFileSync(options.fontPack));
        }
        if (path === '/stock') {
          store
            .catalogue()
            .then((c) => send(res, 200, 'application/json', JSON.stringify(c)), fail);
          return;
        }
        const id = path.startsWith('/stock/') ? parseStockId(path.slice(7)) : undefined;
        if (id === undefined) return send(res, 404, 'text/plain', 'not found');
        store.face(id).then((bin) => {
          if (bin) send(res, 200, 'application/octet-stream', bin);
          else send(res, 404, 'text/plain', `stock face ${id} has no container`);
        }, fail);
      });
    },
  };
}

/** The API's paths in this repository. */
export function repoDevApi(repoRoot: string): Plugin {
  return devApi({
    fontPack: join(repoRoot, 'packages/render/data/fontpack.json'),
    stock: {
      corpus: [join(repoRoot, 'corpus/stock')],
      cache: join(repoRoot, 'apps/studio/.cache/stock'),
    },
  });
}
