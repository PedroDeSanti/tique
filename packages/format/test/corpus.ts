import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CORPUS = join(import.meta.dirname, '..', '..', '..', 'corpus', 'stock');

/** Stock containers fetched by scripts/fetch-stock.ts (not committed). */
export const corpusFiles = (): string[] =>
  existsSync(CORPUS)
    ? readdirSync(CORPUS)
        .filter((f) => f.endsWith('.bin'))
        .toSorted()
    : [];

export const readFace = (name: string) => new Uint8Array(readFileSync(join(CORPUS, name)));
