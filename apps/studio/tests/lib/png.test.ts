import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decodePng as nodeDecode, encodePng } from '@fit3/project/node';
import { describe, expect, test } from 'vitest';

import { decodePng, encodePng as encodeInBrowser } from '@/lib/png';

import { PHOSPHOR } from '../support';

describe('decodePng', () => {
  test('decodes the PHOSPHOR assets exactly as the CLI does', async () => {
    const dirs = ['assets', 'assets/donut', 'assets/battery'];
    const files = dirs.flatMap((d) =>
      readdirSync(join(PHOSPHOR, d))
        .filter((f) => f.endsWith('.png'))
        .slice(0, 12)
        .map((f) => join(PHOSPHOR, d, f))
    );
    expect(files.length).toBeGreaterThan(20);
    const pairs = await Promise.all(
      files.map(async (file) => {
        const bytes = new Uint8Array(readFileSync(file));
        return [await decodePng(bytes), nodeDecode(bytes)] as const;
      })
    );
    for (const [ours, theirs] of pairs) {
      expect([ours.width, ours.height]).toEqual([theirs.width, theirs.height]);
      expect(ours.data).toEqual(theirs.data);
    }
  });

  test('keeps translucent pixels straight, as a canvas would not', async () => {
    const data = new Uint8ClampedArray([10, 200, 30, 7, 255, 0, 0, 255, 0, 0, 0, 0, 1, 2, 3, 128]);
    const png = encodePng({ width: 2, height: 2, data });
    expect((await decodePng(new Uint8Array(png))).data).toEqual(data);
  });

  test('stops inflating once the pixel data outgrows the header', async () => {
    const png = new Uint8Array(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16) }));
    const IHDR_HEIGHT = 20;
    new DataView(png.buffer).setUint32(IHDR_HEIGHT, 1);
    await expect(decodePng(png)).rejects.toThrow('2×1 needs 9');
  });

  test('refuses what is not a PNG', async () => {
    await expect(decodePng(new Uint8Array(16))).rejects.toThrow('not a PNG');
  });
});

describe('encodePng', () => {
  test('encodes a PNG the CLI decodes to the same pixels', async () => {
    const data = new Uint8ClampedArray([10, 200, 30, 7, 255, 0, 0, 255, 0, 0, 0, 0, 1, 2, 3, 128]);
    const png = await encodeInBrowser({ width: 2, height: 2, data });
    expect(nodeDecode(png).data).toEqual(data);
  });
});
