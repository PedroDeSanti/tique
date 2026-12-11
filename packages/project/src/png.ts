// PNG codec for face assets, browser-safe: zlib is injected (node:zlib in node/png.ts,
// DecompressionStream in the browser). 8-bit grey, grey+alpha, RGB and RGBA, non-interlaced in;
// RGBA out.
import type { RgbaImage } from '../../format/src/index.ts';
import { crc32 } from './zip.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/**
 * Largest PNG accepted: 4096 pixels each way, 64 MiB as RGBA. The compiler cuts every picture to
 * the panel, so a picture zoomed far into costs the band nothing more; this only bounds a zlib bomb
 * and what an editor holds in memory.
 */
export const MAX_PNG = { width: 4096, height: 4096 };

/** A PNG's header and its compressed pixel data, before inflating. */
export interface PngChunks {
  width: number;
  height: number;
  /** Bytes per pixel: 1 grey, 2 grey+alpha, 3 RGB, 4 RGBA. */
  channels: number;
  /** The IDAT chunks, in order. */
  idat: Uint8Array[];
  /** Inflated size the header implies: a filter byte plus one row per line. */
  inflatedSize: number;
}

/**
 * Inflate a zlib stream. Should stop after `maxLength` bytes: one byte past the expected size is
 * enough to tell "too long" without inflating a bomb.
 */
export type Inflate = (data: Uint8Array, maxLength: number) => Uint8Array;

export type Deflate = (data: Uint8Array) => Uint8Array;

/** Read a PNG's chunks. Throws on a bad signature, a truncated chunk, an unsupported or oversized image. */
export function scanPng(b: Uint8Array): PngChunks {
  if (b.length < SIGNATURE.length || SIGNATURE.some((x, i) => b[i] !== x))
    throw new Error('not a PNG');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let width = 0;
  let height = 0;
  let type = 0;
  const idat: Uint8Array[] = [];
  for (let i = SIGNATURE.length; i < b.length;) {
    if (i + 12 > b.length) throw new Error('truncated PNG chunk header');
    const n = v.getUint32(i);
    if (i + 12 + n > b.length) throw new Error('truncated PNG chunk');
    const name = String.fromCharCode(...b.subarray(i + 4, i + 8));
    const data = b.subarray(i + 8, i + 8 + n);
    if (name === 'IHDR') {
      width = v.getUint32(i + 8);
      height = v.getUint32(i + 12);
      type = data[9]!;
      if (data[8] !== 8 || data[12] !== 0 || !CHANNELS[type])
        throw new Error(`unsupported PNG (depth ${data[8]}, type ${type}, interlace ${data[12]})`);
    } else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    i += 12 + n;
  }
  if (!(width >= 1 && height >= 1 && width <= MAX_PNG.width && height <= MAX_PNG.height))
    throw new Error(`PNG is ${width}×${height}; at most ${MAX_PNG.width}×${MAX_PNG.height}`);
  const channels = CHANNELS[type]!;
  return { width, height, channels, idat, inflatedSize: height * (width * channels + 1) };
}

/** Undo the per-row filters of inflated PNG data and expand it to RGBA. Throws if `raw` has the wrong size. */
export function unfilterPng(png: PngChunks, raw: Uint8Array): RgbaImage {
  const { width, height, channels: bpp, inflatedSize } = png;
  if (raw.length !== inflatedSize)
    throw new Error(
      `PNG pixel data is ${raw.length} bytes; ${width}×${height} needs ${inflatedSize}`
    );
  const stride = width * bpp;
  const px = new Uint8Array(height * stride);
  for (let y = 0, p = 0; y < height; y++) {
    const filter = raw[p++]!;
    const row = y * stride;
    for (let x = 0; x < stride; x++, p++) {
      const left = x >= bpp ? px[row + x - bpp]! : 0;
      const up = y ? px[row - stride + x]! : 0;
      const upLeft = x >= bpp && y ? px[row - stride + x - bpp]! : 0;
      px[row + x] = (raw[p]! + predict(filter, left, up, upLeft)) & 0xff;
    }
  }
  return { width, height, data: toRgba(px, width * height, bpp) };
}

/** The PNG filter predictor (none, sub, up, average, Paeth). */
function predict(filter: number, left: number, up: number, upLeft: number): number {
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter !== 4) return 0;
  const q = left + up - upLeft;
  const [pa, pb, pc] = [Math.abs(q - left), Math.abs(q - up), Math.abs(q - upLeft)];
  return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
}

function toRgba(px: Uint8Array, pixels: number, bpp: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const s = px.subarray(i * bpp, i * bpp + bpp);
    const grey = bpp <= 2;
    data.set(
      grey
        ? [s[0]!, s[0]!, s[0]!, bpp === 2 ? s[1]! : 255]
        : [s[0]!, s[1]!, s[2]!, bpp === 4 ? s[3]! : 255],
      i * 4
    );
  }
  return data;
}

/** Decode a PNG to RGBA. Throws on anything malformed, truncated or larger than `MAX_PNG`. */
export function decodePng(b: Uint8Array, inflate: Inflate): RgbaImage {
  const png = scanPng(b);
  return unfilterPng(png, inflate(concat(png.idat), png.inflatedSize + 1));
}

/** The rows of `img` as an 8-bit RGBA PNG holds them before deflating, each unfiltered. */
export function pngScanlines({ width, height, data }: RgbaImage): Uint8Array {
  const rowBytes = width * 4;
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++)
    raw.set(data.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  return raw;
}

/** An 8-bit RGBA PNG of `img` around `idat`, its scanlines already deflated. */
export function assemblePng(
  { width, height }: RgbaImage,
  idat: Uint8Array
): Uint8Array<ArrayBuffer> {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return concat([
    new Uint8Array(SIGNATURE),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array()),
  ]);
}

/** Encode RGBA as an 8-bit RGBA PNG, every row unfiltered. */
export const encodePng = (img: RgbaImage, deflate: Deflate): Uint8Array<ArrayBuffer> =>
  assemblePng(img, deflate(pngScanlines(img)));

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
