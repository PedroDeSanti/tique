/**
 * The dev server's stock face store: `corpus/stock` first, then a gitignored cache, then Samsung.
 *
 * @module
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { downloadContainer, fetchCatalogue, type CatalogFace } from '@fit3/project/node/stock.ts';

/** The container's file name for stock face `id`, as the corpus and the cache name it. */
export const stockFileName = (id: number): string =>
  `SM-R390_${String(id).padStart(5, '0')}_256x402.bin`;

/** A stock id from a URL segment: 1–5 digits, else `undefined` (no path can sneak through). */
export function parseStockId(segment: string): number | undefined {
  return /^\d{1,5}$/.test(segment) ? Number(segment) : undefined;
}

/** Where the stock store looks for faces and keeps what it downloads. */
export interface StockDirs {
  /** Read-only folders searched first, such as `corpus/stock`. */
  readonly corpus: readonly string[];
  /** The gitignored cache the downloads go to. */
  readonly cache: string;
}

/** A catalogue file's faces; entries that are not faces are dropped. */
export function parseCatalogue(text: string): CatalogFace[] {
  const json: unknown = JSON.parse(text);
  if (!Array.isArray(json)) throw new Error('catalogue.json is not a list');
  return json.flatMap((f: unknown) =>
    typeof f === 'object' &&
    f !== null &&
    'id' in f &&
    typeof f.id === 'string' &&
    'appId' in f &&
    typeof f.appId === 'string' &&
    'name' in f &&
    typeof f.name === 'string'
      ? [{ id: f.id, appId: f.appId, name: f.name }]
      : []
  );
}

/** The stock face store of the dev server: corpus first, then cache, then Samsung. */
export function stockStore(dirs: StockDirs, net = { fetchCatalogue, downloadContainer }) {
  const find = (name: string) =>
    [...dirs.corpus, dirs.cache].map((d) => join(d, name)).find((f) => existsSync(f));

  async function catalogue(): Promise<CatalogFace[]> {
    const hit = find('catalogue.json');
    if (hit) return parseCatalogue(readFileSync(hit, 'utf8'));
    const faces = await net.fetchCatalogue();
    mkdirSync(dirs.cache, { recursive: true });
    writeFileSync(join(dirs.cache, 'catalogue.json'), JSON.stringify(faces, null, 2));
    return faces;
  }

  async function face(id: number): Promise<Uint8Array | null> {
    const name = stockFileName(id);
    const hit = find(name);
    if (hit) return new Uint8Array(readFileSync(hit));
    const entry = (await catalogue()).find((f) => Number(f.id) === id);
    if (!entry) return null;
    const bin = await net.downloadContainer(entry.appId);
    if (!bin) return null;
    mkdirSync(dirs.cache, { recursive: true });
    writeFileSync(join(dirs.cache, name), bin);
    return bin;
  }

  return { catalogue, face };
}
