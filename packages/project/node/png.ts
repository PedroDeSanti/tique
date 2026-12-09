// Minimal PNG codec for build scripts: 8-bit RGBA/RGB/grey(+alpha), non-interlaced in; RGBA out.
import { deflateSync, inflateSync } from 'node:zlib';
import { crc32 } from 'node:zlib';
import type { RgbaImage } from '../../format/src/index.ts';

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** Largest PNG accepted: the panel. Faces never hold bigger rasters, and it bounds a zlib bomb. */
export const MAX_PNG = { width: 256, height: 402 };

/** Decode a PNG to RGBA. Throws on anything malformed, truncated or larger than `MAX_PNG`. */
export function decodePng(b: Uint8Array): RgbaImage {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let width = 0;
  let height = 0;
  let type = 0;
  const idat: Uint8Array[] = [];
  for (let i = 8; i < b.length;) {
    const n = v.getUint32(i);
    const t = new TextDecoder().decode(b.subarray(i + 4, i + 8));
    const d = b.subarray(i + 8, i + 8 + n);
    if (t === 'IHDR') {
      width = v.getUint32(i + 8);
      height = v.getUint32(i + 12);
      type = d[9]!;
      if (d[8] !== 8 || d[12] !== 0 || !CHANNELS[type])
        throw new Error(`unsupported PNG (depth ${d[8]}, type ${type}, interlace ${d[12]})`);
    } else if (t === 'IDAT') idat.push(d);
    i += 12 + n;
  }
  if (!(width >= 1 && height >= 1 && width <= MAX_PNG.width && height <= MAX_PNG.height))
    throw new Error(`PNG is ${width}×${height}; at most ${MAX_PNG.width}×${MAX_PNG.height}`);
  const bpp = CHANNELS[type]!;
  const stride = width * bpp;
  const expected = height * (stride + 1);
  // One byte past the expected size is enough to tell "too long" without inflating a bomb.
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 });
  if (raw.length !== expected)
    throw new Error(`PNG pixel data is ${raw.length} bytes; ${width}×${height} needs ${expected}`);
  const px = new Uint8Array(height * stride);
  for (let y = 0, p = 0; y < height; y++) {
    const f = raw[p++]!;
    const row = y * stride;
    for (let x = 0; x < stride; x++, p++) {
      const a = x >= bpp ? px[row + x - bpp]! : 0;
      const up = y ? px[row - stride + x]! : 0;
      const c = x >= bpp && y ? px[row - stride + x - bpp]! : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = up;
      else if (f === 3) pred = (a + up) >> 1;
      else if (f === 4) {
        const q = a + up - c;
        const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - up), Math.abs(q - c)];
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[row + x] = (raw[p]! + pred) & 0xff;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = px.subarray(i * bpp, i * bpp + bpp);
    if (bpp <= 2) data.set([s[0]!, s[0]!, s[0]!, bpp === 2 ? s[1]! : 255], i * 4);
    else data.set([s[0]!, s[1]!, s[2]!, bpp === 4 ? s[3]! : 255], i * 4);
  }
  return { width, height, data };
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function encodePng(img: RgbaImage): Uint8Array {
  const { width, height, data } = img;
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ]);
}
