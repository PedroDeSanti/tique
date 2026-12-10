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

/** An Indexed8 raster's palette: 256 entries stored as B, G, R, A (§7.1). */
const PALETTE_BYTES = 1024;

export function decodeRaster(r: Raster): RgbaImage {
  const n = r.width * r.height;
  const out = new Uint8ClampedArray(n * 4);
  const d = r.data;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (r.format === ImageFormat.Indexed8) {
      const bgra = d[PALETTE_BYTES + i]! * 4;
      out[o] = d[bgra + 2]!;
      out[o + 1] = d[bgra + 1]!;
      out[o + 2] = d[bgra]!;
      out[o + 3] = d[bgra + 3]!;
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

/** Packed RGBA key of pixel i; every fully transparent pixel shares key 0. */
const pixelKey = (px: Uint8ClampedArray, i: number) => {
  const a = px[i * 4 + 3]!;
  return a === 0
    ? 0
    : ((px[i * 4]! << 24) | (px[i * 4 + 1]! << 16) | (px[i * 4 + 2]! << 8) | a) >>> 0;
};

/** The distinct colours of an image, in first-seen order: packed RGBA keys and how many pixels use each. */
interface Colors {
  keys: Uint32Array;
  weights: Uint32Array;
}

/** An image's distinct colours, plus the index into them of every pixel. */
function tallyColors(px: Uint8ClampedArray): { colors: Colors; pixelColors: Uint32Array } {
  const n = px.length / 4;
  const indexOfKey = new Map<number, number>();
  const keys: number[] = [];
  const weights: number[] = [];
  const pixelColors = new Uint32Array(n);
  let previousKey = -1;
  let color = 0;
  for (let i = 0; i < n; i++) {
    const key = pixelKey(px, i);
    if (key !== previousKey) {
      previousKey = key;
      color = indexOfKey.get(key) ?? keys.length;
      if (color === keys.length) {
        indexOfKey.set(key, color);
        keys.push(key);
        weights.push(0);
      }
    }
    weights[color]!++;
    pixelColors[i] = color;
  }
  return {
    colors: { keys: Uint32Array.from(keys), weights: Uint32Array.from(weights) },
    pixelColors,
  };
}

/**
 * A median-cut box: the run `order[start, end)` of colour indices and its pixel weight. `score` is
 * the greatest channel spread × weight (0 when the box holds one colour) and `channel` the first
 * channel reaching it.
 */
interface Box {
  start: number;
  end: number;
  weight: number;
  score: number;
  channel: number;
}

/**
 * Median-cut to ≤256 RGBA colours. Returns 1024-byte BGRA palette + one index per pixel.
 * Fully transparent pixels get palette entry 0 to themselves, so they never average into partial alpha.
 */
function quantize(px: Uint8ClampedArray): Uint8Array {
  const { colors, pixelColors } = tallyColors(px);
  const clear = colors.keys.includes(0) ? 1 : 0;
  const order = Uint32Array.from(colors.keys.keys()).filter((color) => colors.keys[color] !== 0);

  const boxes = order.length ? [measureBox(colors, order, 0, order.length)] : [];
  while (boxes.length && boxes.length < 256 - clear) {
    const widest = widestBox(boxes);
    if (widest < 0) break;
    const box = boxes[widest]!;
    sortByChannel(colors, order, box);
    const cut = medianCut(colors, order, box);
    boxes.splice(
      widest,
      1,
      measureBox(colors, order, box.start, cut),
      measureBox(colors, order, cut, box.end)
    );
  }

  const out = new Uint8Array(PALETTE_BYTES + pixelColors.length);
  const palette = Int32Array.from(boxes.flatMap((box) => averageColor(colors, order, box)));
  for (let p = 0; p < palette.length; p += 4) {
    out.set([palette[p + 2]!, palette[p + 1]!, palette[p]!, palette[p + 3]!], p + clear * 4);
  }
  const entries = paletteEntries(colors, order, boxes, palette, clear);
  for (let i = 0; i < pixelColors.length; i++) out[PALETTE_BYTES + i] = entries[pixelColors[i]!]!;
  return out;
}

/**
 * The palette entry of every colour: 0 for transparent, its own box when each box holds one colour,
 * otherwise the nearest averaged entry.
 */
function paletteEntries(
  colors: Colors,
  order: Uint32Array,
  boxes: Box[],
  palette: Int32Array,
  clear: number
): Uint8Array {
  const entries = new Uint8Array(colors.keys.length);
  if (boxes.length === order.length) {
    boxes.forEach((box, i) => (entries[order[box.start]!] = i + clear));
    return entries;
  }
  order.forEach((color) => (entries[color] = nearestEntry(palette, colors.keys[color]!) + clear));
  return entries;
}
/** The box of the colours in `order[start, end)`, with its weight and widest channel. */
function measureBox(colors: Colors, order: Uint32Array, start: number, end: number): Box {
  let weight = 0;
  const lo = [255, 255, 255, 255];
  const hi = [0, 0, 0, 0];
  for (let i = start; i < end; i++) {
    const color = order[i]!;
    const key = colors.keys[color]!;
    weight += colors.weights[color]!;
    for (let c = 0; c < 4; c++) {
      const v = ch(key, c);
      if (v < lo[c]!) lo[c] = v;
      if (v > hi[c]!) hi[c] = v;
    }
  }
  const box = { start, end, weight, score: 0, channel: 0 };
  if (end - start < 2) return box;
  for (let c = 0; c < 4; c++) {
    const score = (hi[c]! - lo[c]!) * weight;
    if (score > box.score) [box.score, box.channel] = [score, c];
  }
  return box;
}

/** Index of the first box with the strictly greatest score, or -1 when none can be split. */
function widestBox(boxes: Box[]): number {
  let widest = -1;
  let widestScore = 0;
  for (let i = 0; i < boxes.length; i++) {
    if (boxes[i]!.score > widestScore) [widest, widestScore] = [i, boxes[i]!.score];
  }
  return widest;
}

/** Stable counting sort of the box's run of `order` by its widest channel's value. */
function sortByChannel(colors: Colors, order: Uint32Array, box: Box): void {
  const run = order.slice(box.start, box.end);
  const valueOf = (color: number) => ch(colors.keys[color]!, box.channel);
  const firstSlot = new Uint32Array(257);
  for (let i = 0; i < run.length; i++) firstSlot[valueOf(run[i]!) + 1]!++;
  for (let v = 1; v < 257; v++) firstSlot[v]! += firstSlot[v - 1]!;
  for (let i = 0; i < run.length; i++) order[box.start + firstSlot[valueOf(run[i]!)]!++] = run[i]!;
}

/** Where a sorted box splits: past the longest prefix weighing at most half, keeping both halves non-empty. */
function medianCut(colors: Colors, order: Uint32Array, box: Box): number {
  const half = box.weight / 2;
  const weightAt = (i: number) => colors.weights[order[i]!]!;
  let cut = box.start;
  for (let acc = 0; cut < box.end - 1 && acc + weightAt(cut) <= half; cut++) acc += weightAt(cut);
  return Math.max(box.start + 1, cut);
}

/** Pixel-weighted mean RGBA of a box, rounded per channel. */
function averageColor(colors: Colors, order: Uint32Array, box: Box): number[] {
  const sum = [0, 0, 0, 0];
  for (let i = box.start; i < box.end; i++) {
    const color = order[i]!;
    const key = colors.keys[color]!;
    const weight = colors.weights[color]!;
    for (let c = 0; c < 4; c++) sum[c]! += ch(key, c) * weight;
  }
  return sum.map((s) => Math.round(s / box.weight));
}

/** Index of the first entry of a flat RGBA palette closest to `key` in squared RGBA distance. */
function nearestEntry(palette: Int32Array, key: number): number {
  const r = ch(key, 0);
  const g = ch(key, 1);
  const b = ch(key, 2);
  const a = ch(key, 3);
  let nearest = 0;
  let nearestDistance = Infinity;
  for (let p = 0; p < palette.length; p += 4) {
    const dr = r - palette[p]!;
    const dg = g - palette[p + 1]!;
    const db = b - palette[p + 2]!;
    const da = a - palette[p + 3]!;
    const d = dr * dr + dg * dg + db * db + da * da;
    if (d < nearestDistance) {
      nearestDistance = d;
      nearest = p / 4;
    }
  }
  return nearest;
}
