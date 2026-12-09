// Draws a parsed style the way the watch would (§14), for previews and decode-back checks.
// Text is approximated: a 5×7 mono digit font scaled to the binding's pixel size (ROM fonts are not in the file).
import {
  decodeRaster,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  WidgetType,
  type FontBindingEntry,
  type RgbaImage,
  type StyleEntry,
} from '../../packages/format/src/index.ts';

export interface Sample {
  /** Live value of a source: digit, weekday (0 = Monday), zero-based month, … */
  value: (source: number) => number;
  /** 0..1 progress of a source, for bars (firmware-owned on the watch; this is FitFace's approximation). */
  fraction: (source: number) => number;
}

const PROGRESS = new Set([29, 37, 41, 48, 70, 71, 115]);
const LEFT = new Set([1, 4, 7, 10, 13, 16, 17, 18, 0xffff]);
const RIGHT = new Set([3, 6, 8, 12, 15, 19, 20, 21]);

const DIGITS = [
  '01110 10001 10011 10101 11001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00010 00100 01000 11111',
  '11111 00010 00100 00010 00001 10001 01110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 11110 00001 00001 10001 01110',
  '00110 01000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 01000 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00010 01100',
].map((g) => g.split(' '));

export const blank = (width = PANEL_WIDTH, height = PANEL_HEIGHT): RgbaImage => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
};

/** Source-over `src` onto `dst` at (x, y), clipped. */
export function blit(dst: RgbaImage, src: RgbaImage, x: number, y: number): void {
  for (let sy = 0; sy < src.height; sy++) {
    const dy = y + sy;
    if (dy < 0 || dy >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = x + sx;
      if (dx < 0 || dx >= dst.width) continue;
      const s = (sy * src.width + sx) * 4;
      const d = (dy * dst.width + dx) * 4;
      const a = src.data[s + 3]! / 255;
      for (let c = 0; c < 3; c++)
        dst.data[d + c] = src.data[s + c]! * a + dst.data[d + c]! * (1 - a);
      dst.data[d + 3] = Math.max(dst.data[d + 3]!, src.data[s + 3]!);
    }
  }
}

function fill(dst: RgbaImage, x0: number, y0: number, w: number, h: number, argb: number): void {
  const rgb = [(argb >>> 16) & 255, (argb >>> 8) & 255, argb & 255];
  for (let y = Math.max(0, y0); y < Math.min(dst.height, y0 + h); y++)
    for (let x = Math.max(0, x0); x < Math.min(dst.width, x0 + w); x++)
      dst.data.set([...rgb, 255], (y * dst.width + x) * 4);
}

/** Roboto-like metrics: advance 0.56 em, digit height 0.71 em, 0.22 em below the box top. */
function drawText(dst: RgbaImage, text: string, x: number, y: number, px: number, argb: number) {
  const adv = Math.round(px * 0.5625);
  const gw = Math.round(px * 0.45);
  const gh = Math.round(px * 0.71);
  const top = y + Math.round(px * 0.22);
  text.split('').forEach((ch, i) => {
    const g = DIGITS[Number(ch)];
    if (!g || ch === ' ') return;
    for (let yy = 0; yy < gh; yy++)
      for (let xx = 0; xx < gw; xx++)
        if (g[Math.floor((yy * 7) / gh)]![Math.floor((xx * 5) / gw)] === '1')
          fill(dst, x + i * adv + 1 + xx, top + yy, 1, 1, argb);
  });
}

/** Render `style` onto `base` (black panel by default). Throws on a Sprite frame past its table. */
export function renderStyle(
  style: StyleEntry,
  fonts: FontBindingEntry[],
  sample: Sample,
  base = blank()
): RgbaImage {
  const img = style.images.map((r) => decodeRaster(r));
  // Drawn rectangles by global index, for alignment targets (§8.2).
  const rects = new Map<number, [number, number, number, number]>();
  const origin = (code: number, target: number, w: number): [number, number] => {
    if (code === 0xffff) return [0, 0];
    const [tx, ty, tw] = rects.get(target) ?? [0, 0, PANEL_WIDTH];
    if (code === 2) return [tx + (tw - w) / 2, ty];
    if (code === 3) return [tx + tw - w, ty];
    return [tx, ty];
  };
  for (const w of style.widgets) {
    let rect: [number, number, number, number] | undefined;
    switch (w.type) {
      case WidgetType.Static: {
        const im = img[w.image]!;
        const [ox, oy] = origin(w.alignCode, w.alignTarget, im.width);
        blit(base, im, ox + w.x, oy + w.y);
        rect = [ox + w.x, oy + w.y, im.width, im.height];
        break;
      }
      case WidgetType.Sprite: {
        const n = w.frames.length;
        const i = PROGRESS.has(w.source)
          ? Math.floor(sample.fraction(w.source) * (n - 1))
          : sample.value(w.source);
        if (!(i >= 0 && i < n)) throw new Error(`source ${w.source}: frame ${i} of ${n}`);
        const im = img[w.frames[i]!]!;
        blit(base, im, w.x, w.y);
        rect = [w.x, w.y, im.width, im.height];
        break;
      }
      case WidgetType.Animation:
        blit(base, img[w.frames[0]!]!, w.x, w.y);
        break;
      case WidgetType.Pair: {
        const [ox, oy] = origin(w.alignCode, w.alignTarget, w.width);
        const digits = w.numberFormat >= 2 && w.numberFormat <= 8 ? w.numberFormat : 1;
        const text = String(sample.value(w.source)).padStart(digits, '0');
        const px = fonts[w.font]!.pixelSize;
        // §8.2: the align code also justifies the text in its box (code 0 centres: v1's steps bug).
        const slack = w.width - text.length * Math.round(px * 0.5625);
        const dx = LEFT.has(w.alignCode)
          ? 0
          : RIGHT.has(w.alignCode)
            ? slack
            : Math.trunc(slack / 2);
        drawText(base, text, ox + w.x + dx, oy + w.y, px, w.color);
        rect = [ox + w.x, oy + w.y, w.width, w.height];
        break;
      }
      case WidgetType.Rule: {
        const pct = Math.trunc(sample.fraction(w.source) * 100);
        const x2 = w.x1 + Math.trunc(((w.x2 - w.x1) * pct) / 100);
        fill(
          base,
          Math.min(w.x1, x2),
          w.y1 - (w.thickness >> 1),
          Math.abs(x2 - w.x1),
          w.thickness,
          w.color
        );
        break;
      }
      default:
        throw new Error(`renderStyle: no drawing for widget type ${w.type}`);
    }
    if (rect) rects.set(w.globalIndex, rect);
  }
  return base;
}

/** Lay images left to right on a dark grey strip, `gap` px apart, top-aligned. */
export function sideBySide(images: RgbaImage[], gap = 12): RgbaImage {
  const width = images.reduce((s, i) => s + i.width, 0) + gap * (images.length + 1);
  const height = Math.max(...images.map((i) => i.height)) + 2 * gap;
  const out = blank(width, height);
  fill(out, 0, 0, width, height, 0xff303030);
  let x = gap;
  for (const im of images) {
    blit(out, im, x, gap);
    x += im.width + gap;
  }
  return out;
}
