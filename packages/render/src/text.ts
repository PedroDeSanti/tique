import {
  CHANGED,
  OPA_MAX,
  OPA_MIN,
  blend,
  box,
  div,
  intersect,
  maskRow,
  areaHeight,
  areaWidth,
  withClip,
  type Area,
  type Ctx,
} from './core.ts';
import { CF_TRUE_COLOR_ALPHA, drawImg, turnedImageArea, type LvImage } from './img.ts';

/** A glyph as lv_font_glyph_dsc_t + its packed bitmap (MSB first, rows not byte aligned). */
export interface Glyph {
  adv: number;
  boxW: number;
  boxH: number;
  ofsX: number;
  ofsY: number;
  bpp: number;
  bitmap: Uint8Array;
}

/** What the text code needs from a font. */
export interface LvFont {
  lineHeight: number;
  baseLine: number;
  glyph(cp: number): Glyph | undefined;
  kern(cp: number, next: number): number;
}

export interface LabelDsc {
  font: LvFont;
  color: number;
  opa?: number;
  letterSpace: number;
  /** 1 left, 2 centre, 3 right (lv_text_align_t). */
  align: number;
}

/** LV_TXT_BREAK_CHARS. */
const BREAK = ' ,.;:-_';

const isBreak = (cp: number) => BREAK.includes(String.fromCodePoint(cp));

/** Code points LVGL draws nothing for, not even the missing-glyph placeholder. */
const isZeroWidth = (cp: number) => cp < 0x20 || cp === 0xf8ff || cp === 0x200c;

/** lv_font_get_glyph_width, with LVGL's placeholder width for a missing glyph. */
function glyphWidth(font: LvFont, cp: number, next: number): number {
  const glyph = font.glyph(cp);
  if (glyph) return glyph.adv + (next ? font.kern(cp, next) : 0);
  if (isZeroWidth(cp)) return 0;
  return (font.lineHeight >> 1) + 2;
}

/** lv_txt_get_next_word (lv_txt.c, LV_TXT_LINE_BREAK_LONG_LEN 0). Returns [advance, word width]. */
function nextWord(
  codePoints: number[],
  from: number,
  font: LvFont,
  letterSpace: number,
  maxW: number,
  force: boolean
): [number, number] {
  if (from >= codePoints.length) return [0, 0];
  let i = from;
  let curW = 0;
  let wordLen = 0;
  let breakIndex = -1;
  let wordW = 0;
  let letter = 0;
  let nxt = 0;
  while (i < codePoints.length) {
    letter = codePoints[i]!;
    nxt = codePoints[i + 1] ?? 0;
    wordLen++;
    const lw = glyphWidth(font, letter, nxt);
    curW += lw;
    if (lw > 0) curW += letterSpace;
    if (breakIndex < 0 && curW - letterSpace > maxW) breakIndex = i;
    if (letter === 10 || letter === 13 || isBreak(letter)) {
      if (i === from && breakIndex < 0) wordW = curW;
      wordLen--;
      break;
    }
    if (breakIndex < 0) wordW = curW;
    i++;
  }
  if (breakIndex < 0) {
    if (wordLen === 0 || (letter === 13 && nxt === 10)) i++;
    return [i - from, wordW];
  }
  if (force) return [breakIndex - from, wordW];
  return [0, 0];
}

/** _lv_txt_get_next_line (lv_txt.c): how many of `codePoints` from `from` go on this line. */
function nextLine(
  codePoints: number[],
  from: number,
  font: LvFont,
  letterSpace: number,
  maxW: number
): number {
  if (from >= codePoints.length) return 0;
  let i = from;
  while (i < codePoints.length && maxW > 0) {
    const [adv, ww] = nextWord(codePoints, i, font, letterSpace, maxW, i === from);
    maxW -= ww;
    if (adv === 0) break;
    i += adv;
    if (codePoints[from] === 10 || codePoints[from] === 13) break;
    if (codePoints[i] === 10 || codePoints[i] === 13) {
      i++;
      break;
    }
  }
  if (i === from) i++;
  return i - from;
}

/** lv_txt_get_width (lv_txt.c). */
function textWidth(
  codePoints: number[],
  from: number,
  n: number,
  font: LvFont,
  letterSpace: number
): number {
  let width = 0;
  for (let i = from; i < from + n; i++) {
    const cw = glyphWidth(
      font,
      codePoints[i]!,
      i + 1 < from + n ? codePoints[i + 1]! : (codePoints[i + 1] ?? 0)
    );
    if (cw > 0) width += cw + letterSpace;
  }
  return width > 0 ? width - letterSpace : 0;
}

/**
 * An lv_label in LV_LABEL_LONG_WRAP mode drawn by lv_draw_label (lv_draw_label.c): `coords` is the label box. Letters are clipped to the
 * box grown by line_height / 4 on every side (the label's ext_draw_size), not to the box itself.
 */
export function drawLabel(ctx: Ctx, d: LabelDsc, coords: Area, text: string): void {
  const opa = d.opa ?? 255;
  if (opa <= OPA_MIN || !text || !intersect(coords, ctx.clip)) return;
  const overflow = div(d.font.lineHeight, 4);
  const clip = intersect(
    {
      x1: coords.x1 - overflow,
      y1: coords.y1 - overflow,
      x2: coords.x2 + overflow,
      y2: coords.y2 + overflow,
    },
    ctx.clip
  );
  if (!clip) return;
  withClip(ctx, clip, () => {
    const codePoints = Array.from(text, (c) => c.codePointAt(0)!);
    const font = d.font;
    const lineH = font.lineHeight;
    const boxW = areaWidth(coords);
    let start = 0;
    let y = coords.y1;
    while (start < codePoints.length) {
      const n = nextLine(codePoints, start, font, d.letterSpace, boxW);
      let x = coords.x1;
      if (d.align === 2) x += div(boxW - textWidth(codePoints, start, n, font, d.letterSpace), 2);
      else if (d.align === 3) x += boxW - textWidth(codePoints, start, n, font, d.letterSpace);
      for (let i = start; i < start + n; i++) {
        const cp = codePoints[i]!;
        const lw = glyphWidth(font, cp, codePoints[i + 1] ?? 0);
        drawLetter(ctx, d, opa, x, y, cp);
        if (lw > 0) x += lw + d.letterSpace;
      }
      start += n;
      y += lineH;
      if (y > ctx.clip.y2) return;
    }
  });
}

/** Coverage of each pixel value per bits-per-pixel, as lv_draw_sw_letter's _lv_bpp*_opa_table. */
const OPA_TABLES: Record<number, number[]> = {
  1: [0, 255],
  2: [0, 85, 170, 255],
  4: Array.from({ length: 16 }, (_, i) => i * 17),
  8: Array.from({ length: 256 }, (_, i) => i),
};

/** LV_USE_FONT_PLACEHOLDER: a missing glyph is drawn as a 1 px border box, line_height / 2 wide. */
function drawPlaceholder(ctx: Ctx, d: LabelDsc, opa: number, px: number, py: number): void {
  const lineHeight = d.font.lineHeight;
  const frame = { x1: px, y1: py, x2: px + (lineHeight >> 1), y2: py + lineHeight };
  for (const side of [
    { ...frame, y2: frame.y1 },
    { ...frame, y1: frame.y2 },
    { ...frame, x2: frame.x1, y1: frame.y1 + 1, y2: frame.y2 - 1 },
    { ...frame, x1: frame.x2, y1: frame.y1 + 1, y2: frame.y2 - 1 },
  ])
    blend(ctx, { area: side, opa, color: d.color });
}

/** lv_draw_letter + lv_draw_sw_letter (lv_draw_sw_letter.c): one code point with its top-left at (px, py). */
function drawLetter(ctx: Ctx, d: LabelDsc, opa: number, px: number, py: number, cp: number): void {
  const font = d.font;
  const glyph = font.glyph(cp);
  if (!glyph) {
    if (!isZeroWidth(cp)) drawPlaceholder(ctx, d, opa, px, py);
    return;
  }
  if (!glyph.boxW || !glyph.boxH) return;
  const gx = px + glyph.ofsX;
  const gy = py + (font.lineHeight - font.baseLine) - glyph.boxH - glyph.ofsY;
  const clip = ctx.clip;
  if (gx + glyph.boxW < clip.x1 || gx > clip.x2 || gy + glyph.boxH < clip.y1 || gy > clip.y2)
    return;
  const bpp = glyph.bpp === 3 ? 4 : glyph.bpp;
  let table = OPA_TABLES[bpp];
  if (!table) return;
  if (opa < OPA_MAX) table = table.map((v) => (v === 255 ? opa : (v * opa) >> 8));
  const area = box(gx, gy, glyph.boxW, glyph.boxH);
  const mask = new Uint8Array(glyph.boxW * glyph.boxH);
  for (let row = 0; row < glyph.boxH; row++)
    for (let col = 0; col < glyph.boxW; col++) {
      const bit = (row * glyph.boxW + col) * bpp;
      const v = (glyph.bitmap[bit >> 3]! >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
      mask[row * glyph.boxW + col] = v ? table[v]! : 0;
    }
  if (ctx.masks.length)
    for (let row = 0; row < glyph.boxH; row++)
      maskRow(ctx, mask, row * glyph.boxW, gx, gy + row, glyph.boxW);
  blend(ctx, { area, opa, color: d.color, mask, maskArea: area, maskRes: CHANGED });
}

/**
 * Text turned by `angle` tenths of a degree (clockwise), the way the firmware builds a turned Comp (0x2c107ee4,
 * 0x2c107cba): a TRUE_COLOR_ALPHA lv_canvas the size of `coords` is cleared to transparent, the text is drawn into it
 * at (0, 0) with lv_canvas_draw_text, and the canvas is shown as an anti-aliased lv_img turned about its centre.
 * Returns the area the turned canvas can cover, or `null` when it is off screen or has no size.
 */
export function drawTurnedLabel(
  ctx: Ctx,
  d: LabelDsc,
  coords: Area,
  text: string,
  angle: number
): Area | null {
  const w = areaWidth(coords);
  const h = areaHeight(coords);
  if (w <= 0 || h <= 0) return null;
  const alpha = new Uint8Array(w * h);
  const canvas: Ctx = {
    buf: new Uint16Array(w * h),
    width: w,
    clip: box(0, 0, w, h),
    masks: [],
    alpha,
  };
  drawLabel(canvas, d, box(0, 0, w, h), text);
  const image: LvImage = { w, h, cf: CF_TRUE_COLOR_ALPHA, color: canvas.buf, alpha };
  const turn = { angle, pivotX: div(w, 2), pivotY: div(h, 2) };
  drawImg(ctx, image, coords, turn);
  return intersect(ctx.clip, turnedImageArea(coords, turn));
}
