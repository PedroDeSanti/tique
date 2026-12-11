/**
 * Samsung's stock faces: from the fit3-archive mirror, else the dev server's proxy
 * (`server/dev-api.ts`).
 *
 * @module
 */

import { containerName } from '@fit3/project';

import { fetchFirst, sourcesOf } from './sources.ts';

export interface StockFace {
  readonly id: string;
  readonly name: string;
}

function isStockFace(f: unknown): f is StockFace {
  return (
    typeof f === 'object' &&
    f !== null &&
    'id' in f &&
    typeof f.id === 'string' &&
    'name' in f &&
    typeof f.name === 'string'
  );
}

async function downloadStock(id: number): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetchFirst(sourcesOf(`stock/${containerName(id)}`, `stock/${id}`));
  return new Uint8Array(await res.arrayBuffer());
}

const stockFaces = new Map<number, Promise<Uint8Array<ArrayBuffer>>>();

/** Stock face `id`'s `.bin`, downloaded once; a failed download is tried again next time. */
export function fetchStock(id: number): Promise<Uint8Array<ArrayBuffer>> {
  const cached = stockFaces.get(id);
  if (cached) return cached;
  const bytes = downloadStock(id);
  stockFaces.set(id, bytes);
  bytes.catch(() => stockFaces.delete(id));
  return bytes;
}

/** The catalogue, sorted by id. */
export async function fetchCatalogue(): Promise<StockFace[]> {
  const json: unknown = await (await fetchFirst(sourcesOf('stock/catalogue.json', 'stock'))).json();
  if (!Array.isArray(json)) throw new Error('the catalogue is not a list');
  return json
    .filter(isStockFace)
    .map((f) => ({ id: f.id, name: f.name }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
}
