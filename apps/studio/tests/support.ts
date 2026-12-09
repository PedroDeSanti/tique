/** Paths and readers the Node tests share. */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { ReadFile } from '@/lib/project';

/** The repository root. */
export const REPO = resolve(import.meta.dirname, '../../..');

/** The PHOSPHOR STATUS project folder. */
export const PHOSPHOR = join(REPO, 'projects/phosphor-status');

/** Stock face `id` from the local corpus, `undefined` when it was not fetched. */
export function corpusFace(id: number): Uint8Array<ArrayBuffer> | undefined {
  const file = join(REPO, `corpus/stock/SM-R390_${String(id).padStart(5, '0')}_256x402.bin`);
  return existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined;
}

/** A reader over folder `dir`. */
export function nodeReader(dir: string): ReadFile {
  return async (path) => new Uint8Array(readFileSync(join(dir, path)));
}
