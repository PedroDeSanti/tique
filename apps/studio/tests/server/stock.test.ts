import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { containerName } from '@fit3/project';

import { parseCatalogue } from '@fit3/project/node/stock.ts';

import { parseStockId, stockStore } from '../../server/stock.ts';

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'fit3-studio-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const CATALOGUE = [
  { id: '00069', appId: 'com.samsung.fit3watchface.sm_r390_0069', name: 'Bold digital' },
];

function fakeNet() {
  const calls: string[] = [];
  return {
    calls,
    net: {
      fetchCatalogue: async () => {
        calls.push('catalogue');
        return CATALOGUE;
      },
      downloadContainer: async (appId: string) => {
        calls.push(appId);
        return new Uint8Array([1, 2, 3]);
      },
    },
  };
}

describe('the trust boundary', () => {
  test('ids are digits only, so no path gets through', () => {
    expect(parseStockId('69')).toBe(69);
    expect(parseStockId('00069')).toBe(69);
    expect(parseStockId('..%2f')).toBeUndefined();
    expect(parseStockId('123456')).toBeUndefined();
    expect(containerName(69)).toBe('SM-R390_00069_256x402.bin');
  });

  test('parseCatalogue drops entries that are not faces', () => {
    expect(parseCatalogue(JSON.stringify([...CATALOGUE, { id: 1 }, null]))).toEqual(CATALOGUE);
  });
});

describe('stockStore', () => {
  test('serves the corpus first, without the network', async () => {
    const corpus = temp();
    writeFileSync(join(corpus, containerName(69)), new Uint8Array([9]));
    const { calls, net } = fakeNet();
    const store = stockStore({ corpus: [corpus], cache: join(temp(), 'cache') }, net);
    expect(await store.face(69)).toEqual(new Uint8Array([9]));
    expect(calls).toEqual([]);
  });

  test('downloads once, then serves the cache', async () => {
    const cache = join(temp(), 'cache');
    const { calls, net } = fakeNet();
    const store = stockStore({ corpus: [], cache }, net);
    expect(await store.face(69)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await store.face(69)).toEqual(new Uint8Array([1, 2, 3]));
    expect(calls).toEqual(['catalogue', 'com.samsung.fit3watchface.sm_r390_0069']);
    expect(new Uint8Array(readFileSync(join(cache, containerName(69))))).toEqual(
      new Uint8Array([1, 2, 3])
    );
    expect(parseCatalogue(readFileSync(join(cache, 'catalogue.json'), 'utf8'))).toEqual(CATALOGUE);
  });

  test('a face the catalogue does not list is null', async () => {
    const cache = join(temp(), 'cache');
    mkdirSync(cache);
    const { net } = fakeNet();
    expect(await stockStore({ corpus: [], cache }, net).face(1234)).toBeNull();
  });
});
