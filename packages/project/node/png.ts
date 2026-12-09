// The PNG codec (../src/png.ts) bound to node:zlib.
import { deflateSync, inflateSync } from 'node:zlib';
import type { RgbaImage } from '../../format/src/index.ts';
import { decodePng as decode, encodePng as encode } from '../src/png.ts';

export { MAX_PNG } from '../src/png.ts';

/** Decode a PNG to RGBA. Throws on anything malformed, truncated or larger than `MAX_PNG`. */
export const decodePng = (b: Uint8Array): RgbaImage =>
  decode(b, (data, maxOutputLength) => inflateSync(data, { maxOutputLength }));

/** Encode RGBA as an 8-bit RGBA PNG. */
export const encodePng = (img: RgbaImage): Uint8Array => encode(img, (data) => deflateSync(data));
