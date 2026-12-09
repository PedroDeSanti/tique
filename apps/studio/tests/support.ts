/** Paths and readers the Node tests share. */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { stockPath } from '@fit3/project/node';

import type { ReadFile } from '@/lib/project';

export const PHOSPHOR = resolve(import.meta.dirname, '../../../projects/phosphor-status');

/** Stock face `id` from the local corpus, `undefined` when it was not fetched. */
export function corpusFace(id: number): Uint8Array<ArrayBuffer> | undefined {
  const file = stockPath(id);
  return existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined;
}

export function nodeReader(dir: string): ReadFile {
  return async (path) => new Uint8Array(readFileSync(join(dir, path)));
}
