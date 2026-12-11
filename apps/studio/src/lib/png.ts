/**
 * PNG decoding and encoding for the browser: `@fit3/project`'s exact codec with the browser's
 * compression streams as its zlib. A canvas would premultiply alpha and round translucent colours,
 * which changes what the compiler encodes.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import { encodePng as encodeWith, scanPng, unfilterPng, type PngChunks } from '@fit3/project';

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

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Encode `image` as PNG. The codec deflates synchronously and the browser does not, so a first pass
 * only collects the rows it would deflate, and the second packs them deflated.
 */
export async function encodePng(image: RgbaImage): Promise<Uint8Array<ArrayBuffer>> {
  let scanlines: Uint8Array = new Uint8Array();
  encodeWith(image, (rows) => (scanlines = rows));
  const deflated = await deflate(scanlines);
  return new Uint8Array(encodeWith(image, () => deflated));
}
