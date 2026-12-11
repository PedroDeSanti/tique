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

/** Where stock face `id`'s store thumbnail is, in the order to try. */
export const previewSources = (id: number): string[] =>
  sourcesOf(`stock/previews/${id}.png`, `stock/previews/${id}.png`);

/** One look of a stock face's time: the style it is in and the colour of its digits. */
export interface StockTimeLook {
  readonly style: number;
  readonly colour: string;
}

/** A stock face whose time is four digit pictures, and its looks. */
export interface StockTime {
  readonly id: number;
  readonly name: string;
  readonly looks: readonly [StockTimeLook, ...StockTimeLook[]];
}

/** Where the picture of stock face `id`'s time in style `style` is, in the order to try. */
export const timeSources = (id: number, style: number): string[] =>
  sourcesOf(`stock/time/${id}-${style}.png`, `stock/time/${id}-${style}.png`);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function lookOf(value: unknown): StockTimeLook[] {
  return isRecord(value) && typeof value.style === 'number' && typeof value.colour === 'string'
    ? [{ style: value.style, colour: value.colour }]
    : [];
}

function stockTimeOf(value: unknown): StockTime[] {
  if (!isRecord(value) || typeof value.id !== 'number' || typeof value.name !== 'string') return [];
  const [first, ...rest] = Array.isArray(value.styles) ? value.styles.flatMap(lookOf) : [];
  return first ? [{ id: value.id, name: value.name, looks: [first, ...rest] }] : [];
}

async function downloadStockTimes(): Promise<StockTime[]> {
  const res = await fetchFirst(sourcesOf('stock/time.json', 'stock/time.json'));
  const json: unknown = await res.json();
  if (!Array.isArray(json)) throw new Error('the stock time index is not a list');
  return json.flatMap(stockTimeOf);
}

let stockTimes: Promise<StockTime[]> | undefined;

/**
 * The stock faces whose time the gallery can take, from the archive's `stock/time.json`, fetched
 * once; a failed fetch is tried again next time.
 */
export function fetchStockTimes(): Promise<StockTime[]> {
  if (stockTimes) return stockTimes;
  const times = downloadStockTimes();
  stockTimes = times;
  times.catch(() => {
    stockTimes = undefined;
  });
  return times;
}
