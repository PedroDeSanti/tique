/**
 * A PNG decoder for the browser, exact like `@fit3/project/node`'s: a canvas would premultiply
 * alpha and round the colour of translucent pixels, which changes what the compiler encodes.
 * 8-bit grey, grey+alpha, RGB and RGBA, non-interlaced; the zlib stream goes through
 * `DecompressionStream('deflate')`.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

async function inflate(parts: Uint8Array<ArrayBuffer>[]): Promise<Uint8Array> {
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Decode PNG `bytes` to straight-alpha RGBA. Throws on a PNG it does not support. */
export async function decodePng(bytes: Uint8Array<ArrayBuffer>): Promise<RgbaImage> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0x89504e47) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let type = 0;
  const idat: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 8; i + 8 <= bytes.length;) {
    const n = v.getUint32(i);
    const t = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    const d = bytes.subarray(i + 8, i + 8 + n);
    if (t === 'IHDR') {
      width = v.getUint32(i + 8);
      height = v.getUint32(i + 12);
      type = d[9]!;
      if (d[8] !== 8 || d[12] !== 0 || !CHANNELS[type])
        throw new Error(`unsupported PNG (depth ${d[8]}, type ${type}, interlace ${d[12]})`);
    } else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    i += 12 + n;
  }
  const bpp = CHANNELS[type]!;
  const raw = await inflate(idat);
  const stride = width * bpp;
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
        const pa = Math.abs(q - a);
        const pb = Math.abs(q - up);
        const pc = Math.abs(q - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[row + x] = (raw[p]! + pred) & 0xff;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, s = 0; i < width * height; i++, s += bpp) {
    const o = i * 4;
    if (bpp <= 2) {
      data[o] = data[o + 1] = data[o + 2] = px[s]!;
      data[o + 3] = bpp === 2 ? px[s + 1]! : 255;
    } else {
      data[o] = px[s]!;
      data[o + 1] = px[s + 1]!;
      data[o + 2] = px[s + 2]!;
      data[o + 3] = bpp === 4 ? px[s + 3]! : 255;
    }
  }
  return { width, height, data };
}
