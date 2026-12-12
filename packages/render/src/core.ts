/**
 * A port of the LVGL 8.3 software renderer paths the Fit3 firmware (R390XXU0AZA3) uses: RGB565 without byte swap,
 * LV_COLOR_MIX_ROUND_OFS 0, 32-bit coordinates, LV_DRAW_COMPLEX. Integer arithmetic follows the C code step by step
 * (truncating division, uint8 wrap-around, arithmetic shifts) so the output matches the firmware pixel for pixel.
 * Source: https://github.com/lvgl/lvgl/tree/release/v8.3 (MIT), src/draw/** and src/widgets/{lv_arc,lv_bar,lv_line,lv_img}.c.
 *
 * This module holds the draw context and blending (lv_draw_sw_blend.c) and the mask list (lv_draw_mask.c).
 *
 * @module
 */

/** Inclusive pixel rectangle, like lv_area_t. */
export interface Area {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const OPA_MIN = 2;
export const OPA_MAX = 253;
export const TRANSP = 0;
export const FULL = 1;
export const CHANGED = 2;
export const UNKNOWN = 3;
export type Res = typeof TRANSP | typeof FULL | typeof CHANGED | typeof UNKNOWN;

export const div = (a: number, b: number) => Math.trunc(a / b);
const udiv255 = (x: number) => (x * 0x8081) >>> 23;
/** lv_area_get_width. */
export const areaWidth = (a: Area) => a.x2 - a.x1 + 1;
/** lv_area_get_height. */
export const areaHeight = (a: Area) => a.y2 - a.y1 + 1;
/** The width × height area whose top-left is (x, y). */
export const box = (x: number, y: number, width: number, height: number): Area => ({
  x1: x,
  y1: y,
  x2: x + width - 1,
  y2: y + height - 1,
});
/** _lv_area_intersect: the common part of two areas, `null` when they do not overlap. */
export const intersect = (a: Area, b: Area): Area | null => {
  const r = {
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
    x2: Math.min(a.x2, b.x2),
    y2: Math.min(a.y2, b.y2),
  };
  return r.x1 <= r.x2 && r.y1 <= r.y2 ? r : null;
};

/** lv_color_mix for 16-bit colour with LV_COLOR_MIX_ROUND_OFS 0 (the "fast" 3-channel trick). */
export function mix(c1: number, c2: number, ratio: number): number {
  const m = (ratio + 4) >> 3;
  const bg = (c2 | (c2 << 16)) & 0x7e0f81f;
  const fg = (c1 | (c1 << 16)) & 0x7e0f81f;
  const r = (((Math.imul((fg - bg) >>> 0, m) >>> 0) >>> 5) + bg) & 0x7e0f81f;
  return ((r >>> 16) | r) & 0xffff;
}

const SIN = [
  0, 572, 1144, 1715, 2286, 2856, 3425, 3993, 4560, 5126, 5690, 6252, 6813, 7371, 7927, 8481, 9032,
  9580, 10126, 10668, 11207, 11743, 12275, 12803, 13328, 13848, 14364, 14876, 15383, 15886, 16383,
  16876, 17364, 17846, 18323, 18794, 19260, 19720, 20173, 20621, 21062, 21497, 21925, 22347, 22762,
  23170, 23571, 23964, 24351, 24730, 25101, 25465, 25821, 26169, 26509, 26841, 27165, 27481, 27788,
  28087, 28377, 28659, 28932, 29196, 29451, 29697, 29934, 30162, 30381, 30591, 30791, 30982, 31163,
  31335, 31498, 31650, 31794, 31927, 32051, 32165, 32269, 32364, 32448, 32523, 32587, 32642, 32687,
  32722, 32747, 32762, 32767,
];

/** lv_trigo_sin: sin(angle°) * 32767. */
export function sin(a: number): number {
  a %= 360;
  if (a < 0) a += 360;
  if (a < 90) return SIN[a]!;
  if (a < 180) return SIN[180 - a]!;
  if (a < 270) return -SIN[a - 180]!;
  return -SIN[360 - a]!;
}

/** One mask of the global mask list: writes coverage into `buf[off .. off+len)` for row `y` starting at `x`. */
export type Mask = (buf: Uint8Array, off: number, x: number, y: number, len: number) => Res;

/** The draw context: the RGB565 frame buffer, the current clip area and LVGL's global mask list. */
export interface Ctx {
  buf: Uint16Array;
  width: number;
  clip: Area;
  masks: Mask[];
  /**
   * Alpha per pixel when the buffer is a TRUE_COLOR_ALPHA canvas, drawn through lv_canvas's fake display and its
   * set_px_cb (set_px_true_color_alpha); absent for the frame.
   */
  alpha?: Uint8Array;
}

/** A black `width` × `height` frame with no masks, clipped to itself. */
export function newCtx(width: number, height: number): Ctx {
  return {
    buf: new Uint16Array(width * height),
    width,
    clip: box(0, 0, width, height),
    masks: [],
  };
}

interface Blend {
  area: Area;
  opa: number;
  color?: number;
  /** Source pixels, row stride = width(srcArea), origin srcArea (lv: blend_area). */
  src?: Uint16Array;
  srcArea?: Area;
  mask?: Uint8Array;
  maskArea?: Area;
  maskRes?: Res;
}

/** Index of pixel (x, y) in a buffer laid out row by row over `area`. */
const offsetIn = (area: Area, x: number, y: number) =>
  (y - area.y1) * areaWidth(area) + (x - area.x1);

/** lv_draw_sw_blend_basic with LV_BLEND_MODE_NORMAL: a colour fill (fill_normal) or an image copy (map_normal). */
export function blend(ctx: Ctx, dsc: Blend): void {
  if (dsc.opa <= OPA_MIN) return;
  if (dsc.mask && dsc.maskRes === TRANSP) return;
  const mask = dsc.maskRes === FULL ? undefined : dsc.mask;
  const clipped = intersect(dsc.area, ctx.clip);
  if (!clipped) return;
  const maskArea = dsc.maskArea ?? dsc.area;
  if (dsc.src) {
    mapNormal(ctx, clipped, dsc.opa, dsc.src, dsc.srcArea ?? dsc.area, mask, maskArea);
    return;
  }
  const color = dsc.color ?? 0;
  if (ctx.alpha) fillSetPx(ctx, ctx.alpha, clipped, color, dsc.opa, mask, maskArea);
  else if (mask) fillThroughMask(ctx, clipped, color, dsc.opa, mask, maskArea);
  else if (dsc.opa >= OPA_MAX) fillOpaque(ctx, clipped, color);
  else fillTranslucent(ctx, clipped, color, dsc.opa);
}

/** lv_color_mix_with_alpha: `fg` at `fgOpa` over `bg` at `bgOpa`, as [colour, opacity]. */
function mixWithAlpha(bg: number, bgOpa: number, fg: number, fgOpa: number): [number, number] {
  if (fgOpa >= OPA_MAX || bgOpa <= OPA_MIN) return [fg, fgOpa];
  if (fgOpa <= OPA_MIN) return [bg, bgOpa];
  if (bgOpa >= OPA_MAX) return [mix(fg, bg, fgOpa), 255];
  const resOpa = 255 - (((255 - fgOpa) * (255 - bgOpa)) >> 8);
  return [mix(fg, bg, div(fgOpa * 255, resOpa)), resOpa];
}

/**
 * fill_set_px into a canvas through set_px_true_color_alpha: each pixel is mixed in with its own opacity, and a
 * masked pixel's opacity is always opa * mask >> 8, so even full coverage lands at 254. A pixel whose opacity ends at
 * or below LV_OPA_MIN keeps its old colour.
 */
function fillSetPx(
  ctx: Ctx,
  alpha: Uint8Array,
  area: Area,
  color: number,
  opa: number,
  mask: Uint8Array | undefined,
  maskArea: Area
): void {
  const { buf, width } = ctx;
  for (let y = area.y1; y <= area.y2; y++) {
    let m0 = offsetIn(maskArea, area.x1, y);
    for (let x = area.x1; x <= area.x2; x++, m0++) {
      const m = mask ? mask[m0]! : 255;
      if (mask && !m) continue;
      const i = y * width + x;
      const [res, resOpa] = mixWithAlpha(buf[i]!, alpha[i]!, color, mask ? (opa * m) >> 8 : opa);
      alpha[i] = resOpa;
      if (resOpa > OPA_MIN) buf[i] = res;
    }
  }
}

function fillOpaque(ctx: Ctx, area: Area, color: number): void {
  const { buf, width } = ctx;
  for (let y = area.y1; y <= area.y2; y++)
    buf.fill(color, y * width + area.x1, y * width + area.x2 + 1);
}

/**
 * fill_normal's premultiplied path for an unmasked translucent fill. Like the C code it caches the result for the
 * previous destination pixel, and that cache starts primed with lv_color_mix(color, black, opa): black destinations
 * get the lv_color_mix result, not the premultiplied one.
 */
function fillTranslucent(ctx: Ctx, area: Area, color: number, opa: number): void {
  const { buf, width } = ctx;
  let lastDest = 0;
  let lastRes = mix(color, 0, opa);
  const opa8 = ((opa + 4) >> 3) << 3;
  const premultR = ((color >> 11) & 31) * opa8;
  const premultG = ((color >> 5) & 63) * opa8;
  const premultB = (color & 31) * opa8;
  const inv = 255 - opa8;
  for (let y = area.y1; y <= area.y2; y++) {
    for (let x = area.x1; x <= area.x2; x++) {
      const i = y * width + x;
      const dst = buf[i]!;
      if (dst !== lastDest) {
        lastDest = dst;
        lastRes =
          (udiv255(premultR + ((dst >> 11) & 31) * inv) << 11) |
          (udiv255(premultG + ((dst >> 5) & 63) * inv) << 5) |
          udiv255(premultB + (dst & 31) * inv);
      }
      buf[i] = lastRes;
    }
  }
}

function fillThroughMask(
  ctx: Ctx,
  area: Area,
  color: number,
  opa: number,
  mask: Uint8Array,
  maskArea: Area
): void {
  const { buf, width } = ctx;
  for (let y = area.y1; y <= area.y2; y++) {
    let m0 = offsetIn(maskArea, area.x1, y);
    for (let x = area.x1; x <= area.x2; x++, m0++) {
      const m = mask[m0]!;
      const i = y * width + x;
      if (opa >= OPA_MAX) buf[i] = m === 255 ? color : mix(color, buf[i]!, m);
      else if (m) {
        const t = m === 255 ? opa : (m * opa) >> 8;
        buf[i] = t === 255 ? color : mix(color, buf[i]!, t);
      }
    }
  }
}

/** map_normal: copies `src` (laid out over `srcArea`) into the frame through the optional mask. */
function mapNormal(
  ctx: Ctx,
  area: Area,
  opa: number,
  src: Uint16Array,
  srcArea: Area,
  mask: Uint8Array | undefined,
  maskArea: Area
): void {
  const { buf, width } = ctx;
  for (let y = area.y1; y <= area.y2; y++) {
    let s = offsetIn(srcArea, area.x1, y);
    let m0 = offsetIn(maskArea, area.x1, y);
    for (let x = area.x1; x <= area.x2; x++, s++, m0++) {
      const i = y * width + x;
      if (!mask) buf[i] = opa >= OPA_MAX ? src[s]! : mix(src[s]!, buf[i]!, opa);
      else {
        const m = mask[m0]!;
        if (!m) continue;
        if (opa > OPA_MAX) buf[i] = m === 255 ? src[s]! : mix(src[s]!, buf[i]!, m);
        else buf[i] = mix(src[s]!, buf[i]!, m >= OPA_MAX ? opa : (opa * m) >> 8);
      }
    }
  }
}

/**
 * lv_draw_mask_apply over the context's mask list for one row of `buf`; a row the masks hide entirely is cleared.
 */
export function maskRow(
  ctx: Ctx,
  buf: Uint8Array,
  off: number,
  x: number,
  y: number,
  len: number
): Res {
  let changed = false;
  for (const mask of ctx.masks) {
    const res = mask(buf, off, x, y, len);
    if (res === TRANSP) {
      buf.fill(0, off, off + len);
      return TRANSP;
    }
    if (res === CHANGED) changed = true;
  }
  return changed ? CHANGED : FULL;
}

/** mask_mix: combines a coverage value already in the buffer with a new one. */
export const mixMask = (act: number, nw: number) =>
  nw >= OPA_MAX ? act : nw <= OPA_MIN ? 0 : udiv255(act * nw);

/** Runs `fn` with `masks` added to the context's mask list (lv_draw_mask_add … lv_draw_mask_remove_id). */
export function withMasks<T>(ctx: Ctx, masks: Mask[], fn: () => T): T {
  const previousCount = ctx.masks.length;
  ctx.masks.push(...masks);
  try {
    return fn();
  } finally {
    ctx.masks.length = previousCount;
  }
}

/** Runs `fn` with `clip` as the context's clip area (the draw_ctx->clip_area swaps of the C code). */
export function withClip(ctx: Ctx, clip: Area, fn: () => void): void {
  const old = ctx.clip;
  ctx.clip = clip;
  try {
    fn();
  } finally {
    ctx.clip = old;
  }
}

/** Fill an area through the active masks, row by row (simple fill when there are none). */
export function fillMasked(ctx: Ctx, area: Area, color: number, opa: number): void {
  const clipped = intersect(area, ctx.clip);
  if (!clipped) return;
  if (!ctx.masks.length) {
    blend(ctx, { area: clipped, opa, color });
    return;
  }
  const len = areaWidth(clipped);
  const mask = new Uint8Array(len);
  for (let y = clipped.y1; y <= clipped.y2; y++) {
    const row = { x1: clipped.x1, x2: clipped.x2, y1: y, y2: y };
    mask.fill(255);
    const res = maskRow(ctx, mask, 0, clipped.x1, y, len);
    blend(ctx, { area: row, opa, color, mask, maskArea: row, maskRes: res });
  }
}
