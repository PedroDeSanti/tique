import { describe, expect, it } from 'vitest';
import { parse, serialize, validate } from '../src/index.ts';
import { corpusFiles, readFace } from './corpus.ts';

const files = corpusFiles();

describe('stock corpus', () => {
  it('is present (run `bun run fetch-stock`)', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s round-trips byte-identically', (name) => {
    const bytes = readFace(name);
    const out = serialize(parse(bytes));
    expect(out.length).toBe(bytes.length);
    expect(Buffer.compare(out, bytes)).toBe(0);
  });

  it.each(files)('%s validates without errors', (name) => {
    const errors = validate(readFace(name)).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });
});
