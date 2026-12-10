import { describe, expect, test } from 'vitest';

import { asFontPack } from '@fit3/render';

import { readFontPack } from '@/lib/fontpack';

const pack = {
  format: 'fit3-fontpack',
  version: 1,
  firmware: 'x',
  lang: 'en',
  nandFonts: false,
  map: {},
  fonts: [],
};

describe('font packs', () => {
  test('accepts a pack', async () => {
    expect(asFontPack(pack)).toBe(pack);
    expect(await readFontPack(new Blob([JSON.stringify(pack)]))).toEqual(pack);
  });

  test('refuses anything else', async () => {
    expect(() => asFontPack({ ...pack, version: 2 })).toThrow('not a fit3 font pack');
    expect(() => asFontPack(null)).toThrow('not a fit3 font pack');
    await expect(readFontPack(new Blob(['[]']))).rejects.toThrow('not a fit3 font pack');
  });
});
