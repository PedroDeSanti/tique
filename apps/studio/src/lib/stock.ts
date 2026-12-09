/**
 * Samsung's stock faces through the dev server's proxy (`server/dev-api.ts`).
 *
 * @module
 */

/** A face of the catalogue. */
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

async function ok(res: Response): Promise<Response> {
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
  return res;
}

/** Stock face `id`'s `.bin`. */
export async function fetchStock(id: number): Promise<Uint8Array<ArrayBuffer>> {
  const res = await ok(await fetch(`/api/stock/${id}`));
  return new Uint8Array(await res.arrayBuffer());
}

/** The catalogue, sorted by id. */
export async function fetchCatalogue(): Promise<StockFace[]> {
  const json: unknown = await (await ok(await fetch('/api/stock'))).json();
  if (!Array.isArray(json)) throw new Error('the catalogue is not a list');
  return json
    .filter(isStockFace)
    .map((f) => ({ id: f.id, name: f.name }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
}
