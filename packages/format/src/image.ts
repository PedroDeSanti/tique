// Raster codecs to and from RGBA8888 (§7.1). Row-major, top-left origin, no padding, no compression.
import { FormatError } from './errors.ts';
import { ImageFormat, type Raster } from './model.ts';

export interface RgbaImage {
  width: number;
  height: number;
  /** width * height * 4 bytes, straight (non-premultiplied) alpha. Same layout as ImageData.data. */
  data: Uint8ClampedArray;
}

const to565 = (r: number, g: number, b: number) =>
  ((((r * 31 + 127) / 255) | 0) << 11) |
  ((((g * 63 + 127) / 255) | 0) << 5) |
  (((b * 31 + 127) / 255) | 0);

export function decodeRaster(r: Raster): RgbaImage {
  const n = r.width * r.height;
  const out = new Uint8ClampedArray(n * 4);
  const d = r.data;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (r.format === ImageFormat.Indexed8) {
      const p = d[1024 + i]! * 4; // palette entry is B,G,R,A
      out[o] = d[p + 2]!;
      out[o + 1] = d[p + 1]!;
      out[o + 2] = d[p]!;
      out[o + 3] = d[p + 3]!;
      continue;
    }
    const stride = r.format === ImageFormat.RGB565A ? 3 : 2;
    const v = d[i * stride]! | (d[i * stride + 1]! << 8);
    out[o] = (((v >> 11) & 31) * 255 + 15) / 31;
    out[o + 1] = (((v >> 5) & 63) * 255 + 31) / 63;
    out[o + 2] = ((v & 31) * 255 + 15) / 31;
    out[o + 3] = stride === 3 ? d[i * 3 + 2]! : 255;
  }
  return { width: r.width, height: r.height, data: out };
}

/** Encode RGBA pixels. RGB565 drops alpha by compositing on black, which is what the watch shows behind an opaque raster. */
export function encodeRaster(img: RgbaImage, format: ImageFormat): Raster {
  const { width, height, data: px } = img;
  if (!width || !height || width > 0xffff || height > 0xffff) {
    throw new FormatError(`image size ${width}x${height} out of range`);
  }
  if (px.length !== width * height * 4) throw new FormatError('pixel buffer size mismatch');
  const n = width * height;
  let data: Uint8Array;
  if (format === ImageFormat.Indexed8) {
    data = quantize(px);
  } else if (format === ImageFormat.RGB565 || format === ImageFormat.RGB565A) {
    const stride = format === ImageFormat.RGB565A ? 3 : 2;
    data = new Uint8Array(n * stride);
    for (let i = 0; i < n; i++) {
      const a = px[i * 4 + 3]!;
      let v: number;
      if (stride === 3) v = a === 0 ? 0 : to565(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!);
      else
        v = to565((px[i * 4]! * a) / 255, (px[i * 4 + 1]! * a) / 255, (px[i * 4 + 2]! * a) / 255);
      data[i * stride] = v & 0xff;
      data[i * stride + 1] = v >> 8;
      if (stride === 3) data[i * 3 + 2] = a;
    }
  } else {
    throw new FormatError(`cannot encode format 0x${(format as number).toString(16)}`);
  }
  return { width, height, format, reserved: 0, data, trailer: new Uint8Array(4) };
}

/** Channel c (0 = R … 3 = A) of a packed RGBA key. */
const ch = (k: number, c: number) => (k >>> (24 - 8 * c)) & 0xff;

/**
 * Median-cut to ≤256 RGBA colours. Returns 1024-byte BGRA palette + one index per pixel.
 * Fully transparent pixels get palette entry 0 to themselves, so they never average into partial alpha.
 */
function quantize(px: Uint8ClampedArray): Uint8Array {
  const n = px.length / 4;
  // Count unique colours; every fully transparent pixel is one colour.
  const counts = new Map<number, number>();
  const keys = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const a = px[i * 4 + 3]!;
    const k =
      a === 0 ? 0 : ((px[i * 4]! << 24) | (px[i * 4 + 1]! << 16) | (px[i * 4 + 2]! << 8) | a) >>> 0;
    keys[i] = k;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const clear = counts.has(0) ? 1 : 0;
  const colors = [...counts.keys()].filter((k) => k !== 0);

  // shortcut: rescans every box per split (~0.9 s for 100k colours), cache box ranges if it gets slow.
  let boxes: number[][] = colors.length ? [colors] : [];
  while (boxes.length && boxes.length < 256 - clear) {
    // Split the box with the widest weighted channel range.
    let best = -1;
    let bestScore = 0;
    let bestChannel = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      let weight = 0;
      for (const k of box) weight += counts.get(k)!;
      for (let c = 0; c < 4; c++) {
        let lo = 255;
        let hi = 0;
        for (const k of box) {
          const v = ch(k, c);
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        const score = (hi - lo) * weight;
        if (score > bestScore) [best, bestScore, bestChannel] = [i, score, c];
      }
    });
    if (best < 0) break;
    const box = boxes[best]!.toSorted((a, b) => ch(a, bestChannel) - ch(b, bestChannel));
    let half = 0;
    for (const k of box) half += counts.get(k)!;
    half /= 2;
    let cut = 0;
    for (let acc = 0; cut < box.length - 1 && acc + counts.get(box[cut]!)! <= half; cut++) {
      acc += counts.get(box[cut]!)!;
    }
    cut = Math.max(1, cut);
    boxes = [...boxes.slice(0, best), box.slice(0, cut), box.slice(cut), ...boxes.slice(best + 1)];
  }

  const out = new Uint8Array(1024 + n);
  const palette: number[][] = boxes.map((box, i) => {
    const sum = [0, 0, 0, 0];
    let w = 0;
    for (const k of box) {
      const cnt = counts.get(k)!;
      for (let c = 0; c < 4; c++) sum[c]! += ch(k, c) * cnt;
      w += cnt;
    }
    const rgba = sum.map((s) => Math.round(s / w));
    out.set([rgba[2]!, rgba[1]!, rgba[0]!, rgba[3]!], (i + clear) * 4);
    return rgba;
  });
  const lookup = new Map<number, number>();
  if (clear) lookup.set(0, 0);
  if (palette.length === colors.length) boxes.forEach((box, i) => lookup.set(box[0]!, i + clear));
  for (let i = 0; i < n; i++) {
    const k = keys[i]!;
    let idx = lookup.get(k);
    if (idx === undefined) {
      let bestD = Infinity;
      idx = 0;
      for (let p = 0; p < palette.length; p++) {
        let d = 0;
        for (let c = 0; c < 4; c++) d += (ch(k, c) - palette[p]![c]!) ** 2;
        if (d < bestD) [bestD, idx] = [d, p + clear];
      }
      lookup.set(k, idx);
    }
    out[1024 + i] = idx;
  }
  return out;
}
