/**
 * Samsung's stock faces: from the fit3-archive mirror, else the dev server's proxy
 * (`server/dev-api.ts`).
 *
 * @module
 */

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

const stockFileName = (id: number) => `SM-R390_${String(id).padStart(5, '0')}_256x402.bin`;

export async function fetchStock(id: number): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetchFirst(sourcesOf(`stock/${stockFileName(id)}`, `stock/${id}`));
  return new Uint8Array(await res.arrayBuffer());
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
