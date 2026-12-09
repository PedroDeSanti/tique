// Text: lv_draw_label.c, lv_draw_sw_letter.c, lv_txt.c.
import {
  CHANGED,
  OPA_MAX,
  OPA_MIN,
  TRANSP,
  applyMasks,
  blend,
  div,
  intersect,
  w,
  withClip,
  type Area,
  type Ctx,
} from './core.ts';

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

const BREAK = ' ,.;:-_';

const isBreak = (cp: number) => BREAK.includes(String.fromCodePoint(cp));

/** lv_font_get_glyph_width, with LVGL's placeholder width for a missing glyph. */
function glyphWidth(f: LvFont, cp: number, next: number): number {
  const g = f.glyph(cp);
  if (g) return g.adv + (next ? f.kern(cp, next) : 0);
  if (cp < 0x20 || cp === 0xf8ff || cp === 0x200c) return 0;
  return (f.lineHeight >> 1) + 2;
}

/** lv_txt_get_next_word (LV_TXT_LINE_BREAK_LONG_LEN 0). Returns [advance, word width]. */
function nextWord(
  t: number[],
  from: number,
  f: LvFont,
  ls: number,
  maxW: number,
  force: boolean
): [number, number] {
  if (from >= t.length) return [0, 0];
  let i = from;
  let curW = 0;
  let wordLen = 0;
  let breakIndex = -1;
  let wordW = 0;
  let letter = 0;
  let nxt = 0;
  while (i < t.length) {
    letter = t[i]!;
    nxt = t[i + 1] ?? 0;
    wordLen++;
    const lw = glyphWidth(f, letter, nxt);
    curW += lw;
    if (lw > 0) curW += ls;
    if (breakIndex < 0 && curW - ls > maxW) breakIndex = i;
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

/** _lv_txt_get_next_line: how many code points of `t` from `from` go on this line. */
function nextLine(t: number[], from: number, f: LvFont, ls: number, maxW: number): number {
  if (from >= t.length) return 0;
  let i = from;
  while (i < t.length && maxW > 0) {
    const [adv, ww] = nextWord(t, i, f, ls, maxW, i === from);
    maxW -= ww;
    if (adv === 0) break;
    i += adv;
    if (t[from] === 10 || t[from] === 13) break;
    if (t[i] === 10 || t[i] === 13) {
      i++;
      break;
    }
  }
  if (i === from) i++;
  return i - from;
}

/** lv_txt_get_width. */
function textWidth(t: number[], from: number, n: number, f: LvFont, ls: number): number {
  let width = 0;
  for (let i = from; i < from + n; i++) {
    const cw = glyphWidth(f, t[i]!, i + 1 < from + n ? t[i + 1]! : (t[i + 1] ?? 0));
    if (cw > 0) width += cw + ls;
  }
  return width > 0 ? width - ls : 0;
}

/**
 * An lv_label in LV_LABEL_LONG_WRAP mode drawn by lv_draw_label: `coords` is the label box. Letters are clipped to the
 * box grown by line_height / 4 on every side (the label's ext_draw_size), not to the box itself.
 */
export function drawLabel(ctx: Ctx, d: LabelDsc, coords: Area, text: string): void {
  const opa = d.opa ?? 255;
  if (opa <= OPA_MIN || !text || !intersect(coords, ctx.clip)) return;
  const e = div(d.font.lineHeight, 4);
  const clip = intersect(
    { x1: coords.x1 - e, y1: coords.y1 - e, x2: coords.x2 + e, y2: coords.y2 + e },
    ctx.clip
  );
  if (!clip) return;
  withClip(ctx, clip, () => {
    const t = Array.from(text, (c) => c.codePointAt(0)!);
    const f = d.font;
    const lineH = f.lineHeight;
    const boxW = w(coords);
    let start = 0;
    let y = coords.y1;
    while (start < t.length) {
      const n = nextLine(t, start, f, d.letterSpace, boxW);
      let x = coords.x1;
      if (d.align === 2) x += div(boxW - textWidth(t, start, n, f, d.letterSpace), 2);
      else if (d.align === 3) x += boxW - textWidth(t, start, n, f, d.letterSpace);
      for (let i = start; i < start + n; i++) {
        const cp = t[i]!;
        const lw = glyphWidth(f, cp, t[i + 1] ?? 0);
        drawLetter(ctx, d, opa, x, y, cp);
        if (lw > 0) x += lw + d.letterSpace;
      }
      start += n;
      y += lineH;
      if (y > ctx.clip.y2) return;
    }
  });
}

const OPA_TABLES: Record<number, number[]> = {
  1: [0, 255],
  2: [0, 85, 170, 255],
  4: Array.from({ length: 16 }, (_, i) => i * 17),
  8: Array.from({ length: 256 }, (_, i) => i),
};

function drawLetter(ctx: Ctx, d: LabelDsc, opa: number, px: number, py: number, cp: number): void {
  const f = d.font;
  const g = f.glyph(cp);
  if (!g) {
    if (cp < 0x20 || cp === 0xf8ff || cp === 0x200c) return;
    // LV_USE_FONT_PLACEHOLDER: a 1 px border box, line_height/2 wide
    const bw = f.lineHeight >> 1;
    const a = { x1: px, y1: py, x2: px + bw, y2: py + f.lineHeight };
    for (const side of [
      { ...a, y2: a.y1 },
      { ...a, y1: a.y2 },
      { ...a, x2: a.x1, y1: a.y1 + 1, y2: a.y2 - 1 },
      { ...a, x1: a.x2, y1: a.y1 + 1, y2: a.y2 - 1 },
    ])
      blend(ctx, { area: side, opa, color: d.color });
    return;
  }
  if (!g.boxW || !g.boxH) return;
  const gx = px + g.ofsX;
  const gy = py + (f.lineHeight - f.baseLine) - g.boxH - g.ofsY;
  const c = ctx.clip;
  if (gx + g.boxW < c.x1 || gx > c.x2 || gy + g.boxH < c.y1 || gy > c.y2) return;
  const bpp = g.bpp === 3 ? 4 : g.bpp;
  let table = OPA_TABLES[bpp];
  if (!table) return;
  if (opa < OPA_MAX) table = table.map((v) => (v === 255 ? opa : (v * opa) >> 8));
  const area = { x1: gx, x2: gx + g.boxW - 1, y1: gy, y2: gy + g.boxH - 1 };
  const mask = new Uint8Array(g.boxW * g.boxH);
  for (let r = 0; r < g.boxH; r++)
    for (let col = 0; col < g.boxW; col++) {
      const bit = (r * g.boxW + col) * bpp;
      const v = (g.bitmap[bit >> 3]! >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
      mask[r * g.boxW + col] = v ? table[v]! : 0;
    }
  if (ctx.masks.length)
    for (let r = 0; r < g.boxH; r++) {
      const res = applyMasks(ctx, mask, r * g.boxW, gx, gy + r, g.boxW);
      if (res === TRANSP) mask.fill(0, r * g.boxW, (r + 1) * g.boxW);
    }
  blend(ctx, { area, opa, color: d.color, mask, maskArea: area, maskRes: CHANGED });
}
