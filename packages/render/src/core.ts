// A port of the LVGL 8.3 software renderer paths the Fit3 firmware (R390XXU0AZA3) uses: RGB565 without byte swap,
// LV_COLOR_MIX_ROUND_OFS 0, 32-bit coordinates, LV_DRAW_COMPLEX. Integer arithmetic follows the C code step by step
// (truncating division, uint8 wrap-around, arithmetic shifts) so the output matches the firmware pixel for pixel.
// Source: https://github.com/lvgl/lvgl/tree/release/v8.3 (MIT), src/draw/** and src/widgets/{lv_arc,lv_bar,lv_line,lv_img}.c.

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
export const w = (a: Area) => a.x2 - a.x1 + 1;
export const h = (a: Area) => a.y2 - a.y1 + 1;
/** The width × height area whose top-left is (x, y). */
export const box = (x: number, y: number, width: number, height: number): Area => ({
  x1: x,
  y1: y,
  x2: x + width - 1,
  y2: y + height - 1,
});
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
export function mix(c1: number, c2: number, m: number): number {
  m = (m + 4) >> 3;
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

// Draw context and blending: lv_draw_sw_blend.c, lv_draw_mask.c (lv_draw_mask_apply).

/** One mask of the global mask list: writes coverage into `buf[off .. off+len)` for row `y` starting at `x`. */
export type Mask = (buf: Uint8Array, off: number, x: number, y: number, len: number) => Res;

/** The draw context: the RGB565 frame buffer, the current clip area and LVGL's global mask list. */
export interface Ctx {
  buf: Uint16Array;
  width: number;
  clip: Area;
  masks: Mask[];
}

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

export function blend(ctx: Ctx, d: Blend): void {
  if (d.opa <= OPA_MIN) return;
  if (d.mask && d.maskRes === TRANSP) return;
  const mask = d.maskRes === FULL ? undefined : d.mask;
  const a = intersect(d.area, ctx.clip);
  if (!a) return;
  const { buf, width } = ctx;
  const opa = d.opa;
  const sa = d.srcArea ?? d.area;
  const sw = w(sa);
  const ma = d.maskArea ?? d.area;
  const mw = w(ma);
  if (!d.src) {
    const color = d.color ?? 0;
    if (!mask) {
      if (opa >= OPA_MAX) {
        for (let y = a.y1; y <= a.y2; y++) buf.fill(color, y * width + a.x1, y * width + a.x2 + 1);
        return;
      }
      // fill_normal's premultiplied path, including its cached first result for black pixels
      let lastDest = 0;
      let lastRes = mix(color, 0, opa);
      const o = ((opa + 4) >> 3) << 3;
      const pr = ((color >> 11) & 31) * o;
      const pg = ((color >> 5) & 63) * o;
      const pb = (color & 31) * o;
      const inv = 255 - o;
      for (let y = a.y1; y <= a.y2; y++) {
        for (let x = a.x1; x <= a.x2; x++) {
          const i = y * width + x;
          const dst = buf[i]!;
          if (dst !== lastDest) {
            lastDest = dst;
            lastRes =
              (udiv255(pr + ((dst >> 11) & 31) * inv) << 11) |
              (udiv255(pg + ((dst >> 5) & 63) * inv) << 5) |
              udiv255(pb + (dst & 31) * inv);
          }
          buf[i] = lastRes;
        }
      }
      return;
    }
    for (let y = a.y1; y <= a.y2; y++) {
      let m0 = (y - ma.y1) * mw + (a.x1 - ma.x1);
      for (let x = a.x1; x <= a.x2; x++, m0++) {
        const m = mask[m0]!;
        const i = y * width + x;
        if (opa >= OPA_MAX) buf[i] = m === 255 ? color : mix(color, buf[i]!, m);
        else if (m) {
          const t = m === 255 ? opa : (m * opa) >> 8;
          buf[i] = t === 255 ? color : mix(color, buf[i]!, t);
        }
      }
    }
    return;
  }
  const src = d.src;
  for (let y = a.y1; y <= a.y2; y++) {
    let s = (y - sa.y1) * sw + (a.x1 - sa.x1);
    let m0 = (y - ma.y1) * mw + (a.x1 - ma.x1);
    for (let x = a.x1; x <= a.x2; x++, s++, m0++) {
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
  for (const m of ctx.masks) {
    const r = m(buf, off, x, y, len);
    if (r === TRANSP) {
      buf.fill(0, off, off + len);
      return TRANSP;
    }
    if (r === CHANGED) changed = true;
  }
  return changed ? CHANGED : FULL;
}

export const mixMask = (act: number, nw: number) =>
  nw >= OPA_MAX ? act : nw <= OPA_MIN ? 0 : udiv255(act * nw);

export function withMasks<T>(ctx: Ctx, masks: Mask[], fn: () => T): T {
  const n = ctx.masks.length;
  ctx.masks.push(...masks);
  try {
    return fn();
  } finally {
    ctx.masks.length = n;
  }
}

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
  const a = intersect(area, ctx.clip);
  if (!a) return;
  if (!ctx.masks.length) {
    blend(ctx, { area: a, opa, color });
    return;
  }
  const len = w(a);
  const mask = new Uint8Array(len);
  for (let y = a.y1; y <= a.y2; y++) {
    const row = { x1: a.x1, x2: a.x2, y1: y, y2: y };
    mask.fill(255);
    const res = maskRow(ctx, mask, 0, a.x1, y, len);
    blend(ctx, { area: row, opa, color, mask, maskArea: row, maskRes: res });
  }
}
