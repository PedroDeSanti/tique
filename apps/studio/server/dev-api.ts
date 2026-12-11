/**
 * The dev server's API (`vite dev` and the browser tests only; a production build has none):
 *
 * - `GET /api/fontpack`: `packages/render/data/fontpack.json` when it was extracted, else 404.
 *   It holds Samsung glyphs, so it is served from disk and never bundled.
 * - `GET /api/stock`: the catalogue, `[{ id, appId, name }]`.
 * - `GET /api/stock/:id`: stock face `id`'s `.bin`, from `corpus/stock`, the cache or Samsung.
 * - `GET /api/stock/time.json`, `/api/stock/previews/:id.png`, `/api/stock/time/:id-:style.png`:
 *   the stock faces' derived pictures and time index, from a local fit3-archive checkout
 *   (`scripts/stock-thumbnails.ts` writes them).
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
  readonly fontPack: string;
  readonly stock: StockDirs;
  /** The fit3-archive checkout's `stock` folder, where the derived pictures are written. */
  readonly derived: string;
}

/** The derived files the API serves, matched whole so no other path can be read. */
const DERIVED = /^\/stock\/(time\.json|previews\/\d{1,5}\.png|time\/\d{1,5}-\d{1,2}\.png)$/;

/** The derived file API path `path` asks for, relative to the archive's `stock` folder; `undefined` for any other path. */
export const derivedFile = (path: string): string | undefined => DERIVED.exec(path)?.[1];

function send(res: ServerResponse, status: number, type: string, body: string | Uint8Array) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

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
        const derived = derivedFile(path);
        if (derived) {
          const file = join(options.derived, derived);
          if (!existsSync(file)) return send(res, 404, 'text/plain', `no ${derived}`);
          const type = derived.endsWith('.json') ? 'application/json' : 'image/png';
          return send(res, 200, type, readFileSync(file));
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

/** The dev API over this repository's font pack, stock corpus and cache, and the fit3-archive beside it. */
export function repoDevApi(repoRoot: string): Plugin {
  return devApi({
    fontPack: join(repoRoot, 'packages/render/data/fontpack.json'),
    stock: {
      corpus: [join(repoRoot, 'corpus/stock')],
      cache: join(repoRoot, 'apps/studio/.cache/stock'),
    },
    derived: join(repoRoot, '../fit3-archive/stock'),
  });
}
