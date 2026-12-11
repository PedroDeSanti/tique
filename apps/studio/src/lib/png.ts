/**
 * PNG decoding and encoding for the browser: `@fit3/project`'s exact codec with the browser's
 * compression streams as its zlib. A canvas would premultiply alpha and round translucent colours,
 * which changes what the compiler encodes.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import { assemblePng, pngScanlines, scanPng, unfilterPng, type PngChunks } from '@fit3/project';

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

/** Encode `image` as PNG, deflated by the browser. */
export async function encodePng(image: RgbaImage): Promise<Uint8Array<ArrayBuffer>> {
  return assemblePng(image, await deflate(pngScanlines(image)));
}

/** `image` as a PNG file named `name`. */
export async function pngFile(name: string, image: RgbaImage): Promise<File> {
  return new File([await encodePng(image)], name, { type: 'image/png' });
}
