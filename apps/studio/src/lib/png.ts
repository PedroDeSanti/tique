/**
 * PNG decoding and encoding for the browser: `@fit3/project`'s exact codec, inflating with
 * `DecompressionStream` and deflating to stored blocks. A canvas would premultiply alpha and round
 * translucent colours, which changes what the compiler encodes.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import { encodePng as encodePngWith, scanPng, unfilterPng, type PngChunks } from '@fit3/project';

async function inflate(png: PngChunks): Promise<Uint8Array> {
  const enoughToTellItIsTooLong = png.inflatedSize + 1;
  const out = new Uint8Array(enoughToTellItIsTooLong);
  let length = 0;
  const idat = new Blob(png.idat.map((chunk) => chunk.slice()));
  const stream = idat.stream().pipeThrough(new DecompressionStream('deflate'));
  for await (const chunk of stream) {
    const taken = chunk.subarray(0, out.length - length);
    out.set(taken, length);
    length += taken.length;
    if (length === out.length) break;
  }
  return out.subarray(0, length);
}

/** Decode PNG `bytes` to straight-alpha RGBA. Throws on a PNG it does not support. */
export async function decodePng(bytes: Uint8Array): Promise<RgbaImage> {
  const png = scanPng(bytes);
  return unfilterPng(png, await inflate(png));
}

const STORED_BLOCK_LIMIT = 0xffff;
const ADLER_MODULUS = 65521;
const ZLIB_HEADER = [0x78, 0x01];
const STORED_BLOCK_HEADER_BYTES = 5;

function adler32(data: Uint8Array): number {
  let low = 1;
  let high = 0;
  for (const byte of data) {
    low = (low + byte) % ADLER_MODULUS;
    high = (high + low) % ADLER_MODULUS;
  }
  return ((high << 16) | low) >>> 0;
}

/** `data` as a zlib stream of stored blocks: exact and synchronous, at the cost of no compression. */
function storedZlib(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / STORED_BLOCK_LIMIT));
  const out = new Uint8Array(
    ZLIB_HEADER.length + blocks * STORED_BLOCK_HEADER_BYTES + data.length + 4
  );
  const view = new DataView(out.buffer);
  out.set(ZLIB_HEADER);
  let at = ZLIB_HEADER.length;
  for (let block = 0; block < blocks; block++) {
    const part = data.subarray(block * STORED_BLOCK_LIMIT, (block + 1) * STORED_BLOCK_LIMIT);
    const isLast = block === blocks - 1;
    out[at] = isLast ? 1 : 0;
    view.setUint16(at + 1, part.length, true);
    view.setUint16(at + 3, ~part.length & 0xffff, true);
    out.set(part, at + STORED_BLOCK_HEADER_BYTES);
    at += STORED_BLOCK_HEADER_BYTES + part.length;
  }
  view.setUint32(at, adler32(data));
  return out;
}

/** Encode straight-alpha RGBA as a PNG, pixel for pixel, as a canvas would not. */
export const encodePng = (image: RgbaImage): Uint8Array<ArrayBuffer> =>
  new Uint8Array(encodePngWith(image, storedZlib));
