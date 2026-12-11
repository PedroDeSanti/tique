/**
 * PNG decoding and encoding for the browser: `@fit3/project`'s exact codec with the browser's
 * compression streams as its zlib. A canvas would premultiply alpha and round translucent colours,
 * which changes what the compiler encodes, so only pictures too big for the exact codec are decoded
 * by the browser, to be shrunk to fit.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import { assemblePng, pngScanlines, scanPng, unfilterPng, type PngChunks } from '@fit3/project';

import { fitsIn, fittedSize, resampled } from './resample.ts';
import type { Size } from './viewport.ts';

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

/** A picture to add to a face, named after its file: shrunk to fit, and from what size, when it was bigger than allowed. */
export interface FittedPicture {
  readonly name: string;
  readonly picture: RgbaImage;
  readonly scaled?: { readonly from: Size; readonly to: Size };
}

function pixelsOf(bitmap: ImageBitmap): RgbaImage {
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
  if (!context) throw new Error('this browser cannot read the pixels of a picture');
  context.drawImage(bitmap, 0, 0);
  const { width, height, data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data };
}

/**
 * Picture `file` as it can go on the band: as is when it fits inside `limit`, else shrunk to fit,
 * keeping its aspect ratio. A picture bigger than `MAX_PNG` is more than {@link decodePng} reads, so
 * the browser decodes it.
 */
export async function fittedPicture(file: File, limit: Size): Promise<FittedPicture> {
  const bitmap = await createImageBitmap(file, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  try {
    const name = file.name;
    if (fitsIn(bitmap, limit))
      return { name, picture: await decodePng(new Uint8Array(await file.arrayBuffer())) };
    const to = fittedSize(bitmap, limit);
    const from = { width: bitmap.width, height: bitmap.height };
    const picture = resampled(pixelsOf(bitmap), to.width, to.height, 'smooth');
    return { name, picture, scaled: { from, to } };
  } finally {
    bitmap.close();
  }
}
