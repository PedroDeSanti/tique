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
const TRANSP = 0;
const FULL = 1;
const CHANGED = 2;
const UNKNOWN = 3;
type Res = typeof TRANSP | typeof FULL | typeof CHANGED | typeof UNKNOWN;

const div = (a: number, b: number) => Math.trunc(a / b);
const udiv255 = (x: number) => (x * 0x8081) >>> 23;
const w = (a: Area) => a.x2 - a.x1 + 1;
const h = (a: Area) => a.y2 - a.y1 + 1;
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

// ---------------------------------------------------------------------------------------------------------------
// Draw context and blending (lv_draw_sw_blend.c)

/** One mask of the global mask list: writes coverage into `buf[off .. off+len)` for row `y` starting at `x`. */
type Mask = (buf: Uint8Array, off: number, x: number, y: number, len: number) => Res;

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
    clip: { x1: 0, y1: 0, x2: width - 1, y2: height - 1 },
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

function blend(ctx: Ctx, d: Blend): void {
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

/** lv_draw_mask_apply over the context's mask list. */
function applyMasks(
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
    if (r === TRANSP) return TRANSP;
    if (r === CHANGED) changed = true;
  }
  return changed ? CHANGED : FULL;
}

const mixMask = (act: number, nw: number) =>
  nw >= OPA_MAX ? act : nw <= OPA_MIN ? 0 : udiv255(act * nw);

// ---------------------------------------------------------------------------------------------------------------
// Masks (lv_draw_mask.c)

interface Circle {
  opa: number[];
  start: number[];
  xStart: number[];
}
const circles = new Map<number, Circle>();

/** circ_calc_aa4: the 4x-upscaled anti-aliased circle edge table. */
function circle(radius: number): Circle {
  const hit = circles.get(radius);
  if (hit) return hit;
  let c: Circle;
  if (radius === 1) c = { opa: [180], start: [0, 1], xStart: [0] };
  else {
    const cx: number[] = [];
    const cy: number[] = [];
    const opa: number[] = [];
    const put = (x: number, y: number, o: number) => {
      cx.push(x);
      cy.push(y);
      opa.push((o * 16) & 0xff);
    };
    const p = { x: radius * 4, y: 0, tmp: 1 - radius * 4 };
    const next = () => {
      if (p.tmp <= 0) p.tmp += 2 * p.y + 3;
      else {
        p.tmp += 2 * (p.y - p.x) + 5;
        p.x--;
      }
      p.y++;
    };
    const xi: [number, number, number, number] = [p.x >> 2, 0, 0, 0];
    const xf: [number, number, number, number] = [0, 0, 0, 0];
    let y8 = 0;
    while (p.y <= p.x) {
      let i = 0;
      for (; i < 4; i++) {
        next();
        if (p.y > p.x) break;
        xi[i] = p.x >> 2;
        xf[i] = p.x & 3;
      }
      if (i !== 4) break;
      const [x0, x1, x2, x3] = xi;
      const [f0, f1, f2, f3] = xf;
      if (x0 === x3) put(x0, y8, f0 + f1 + f2 + f3);
      else if (x0 !== x1) {
        put(x0, y8, f0);
        put(x0 - 1, y8, 4 + f1 + f2 + f3);
      } else if (x0 !== x2) {
        put(x0, y8, f0 + f1);
        put(x0 - 1, y8, 8 + f2 + f3);
      } else {
        put(x0, y8, f0 + f1 + f2);
        put(x0 - 1, y8, 12 + f3);
      }
      y8++;
    }
    const mid = radius * 723;
    const mi = mid >> 10;
    if (cx[cx.length - 1] !== mi || cy[cy.length - 1] !== mi) {
      let t = mid - (mi << 10);
      if (t <= 512) t = (t * t * 2) >> 16;
      else {
        t = 1024 - t;
        t = 15 - ((t * t * 2) >> 16);
      }
      put(mi, mi, t);
    }
    for (let i = cx.length - 2; i >= 0; i--) {
      cx.push(cy[i]!);
      cy.push(cx[i]!);
      opa.push(opa[i]!);
    }
    const start: number[] = [0];
    const xStart: number[] = [];
    let y = 0;
    let i = 0;
    while (i < cx.length) {
      start[y] = i;
      xStart[y] = cx[i]!;
      for (; cy[i] === y && i < cx.length; i++) xStart[y] = Math.min(xStart[y]!, cx[i]!);
      y++;
    }
    start[y] = cx.length;
    c = { opa, start, xStart };
  }
  circles.set(radius, c);
  return c;
}

/** lv_draw_mask_radius_init + lv_draw_mask_radius. `outer` keeps the outside (inverted). */
export function radiusMask(rect: Area, radius: number, outer: boolean): Mask {
  const rw = w(rect);
  const rh = h(rect);
  radius = Math.max(0, Math.min(radius, Math.min(rw, rh) >> 1));
  const cir = radius ? circle(radius) : undefined;
  return (buf, off, absX, absY, len) => {
    if (absY < rect.y1 || absY > rect.y2) return outer ? FULL : TRANSP;
    if (
      (absX >= rect.x1 + radius && absX + len <= rect.x2 - radius) ||
      (absY >= rect.y1 + radius && absY <= rect.y2 - radius)
    ) {
      if (!outer) {
        const last = rect.x1 - absX;
        if (last > len) return TRANSP;
        if (last >= 0) buf.fill(0, off, off + last);
        const first = rect.x2 - absX + 1;
        if (first <= 0) return TRANSP;
        if (first < len) buf.fill(0, off + first, off + len);
        return last === 0 && first === len ? FULL : CHANGED;
      }
      let first = rect.x1 - absX;
      if (first < 0) first = 0;
      if (first <= len) {
        let last = rect.x2 - absX - first + 1;
        if (first + last > len) last = len - first;
        if (last >= 0) buf.fill(0, off + first, off + first + last);
      }
      return CHANGED;
    }
    const k = rect.x1 - absX;
    const x = absX - rect.x1;
    const y = absY - rect.y1;
    void x;
    const cirY = y < radius ? radius - y - 1 : y - (rh - radius);
    const c = cir!;
    const s = c.start[cirY]!;
    const aaLen = c.start[cirY + 1]! - s;
    const xStart = c.xStart[cirY]!;
    let right = k + rw - radius + xStart;
    let left = k + radius - xStart - 1;
    let i = 0;
    for (; i < aaLen; i++) {
      const o = c.opa[s + aaLen - i - 1]!;
      const v = outer ? 255 - o : o;
      if (right + i >= 0 && right + i < len)
        buf[off + right + i] = mixMask(v, buf[off + right + i]!);
      if (left - i >= 0 && left - i < len) buf[off + left - i] = mixMask(v, buf[off + left - i]!);
    }
    const clamp = (v: number) => Math.max(0, Math.min(v, len));
    if (!outer) {
      right = clamp(right + i);
      buf.fill(0, off + right, off + len);
      left = clamp(left - aaLen + 1);
      buf.fill(0, off, off + left);
    } else {
      const cs = clamp(left + 1);
      const cl = Math.max(0, Math.min(right - cs, len - cs));
      buf.fill(0, off + cs, off + cs + cl);
    }
    return CHANGED;
  };
}

const LEFT = 0;
const RIGHT = 1;
const TOP = 2;
const BOTTOM = 3;

interface LineParam {
  p1x: number;
  p1y: number;
  side: number;
  flat: boolean;
  yxSteep: number;
  xySteep: number;
  steep: number;
  inv: boolean;
  spx: number;
}

/** lv_draw_mask_line_points_init. */
function lineParam(p1x: number, p1y: number, p2x: number, p2y: number, side: number): LineParam {
  if (p1y === p2y && side === BOTTOM) {
    p1y--;
    p2y--;
  }
  if (p1y > p2y) [p1x, p2x, p1y, p2y] = [p2x, p1x, p2y, p1y];
  const flat = Math.abs(p2x - p1x) > Math.abs(p2y - p1y);
  const dx = p2x - p1x;
  const dy = p2y - p1y;
  let yx = 0;
  let xy = 0;
  if (dx) yx = (div(1 << 20, dx) * dy) >> 10;
  if (dy) xy = (div(1 << 20, dy) * dx) >> 10;
  const steep = flat ? yx : xy;
  let inv = false;
  if (side === RIGHT) inv = true;
  else if (side === TOP) inv = steep > 0;
  else if (side === BOTTOM) inv = !(steep > 0);
  let spx = steep >> 2;
  if (steep < 0) spx = -spx;
  return { p1x, p1y, side, flat, yxSteep: yx, xySteep: xy, steep, inv, spx };
}

/** lv_draw_mask_line. */
function lineApply(
  p: LineParam,
  buf: Uint8Array,
  off: number,
  absX: number,
  absY: number,
  len: number
): Res {
  absY -= p.p1y;
  absX -= p.p1x;
  if (p.steep === 0) {
    if (p.flat) {
      if (p.side === LEFT || p.side === RIGHT) return FULL;
      if (p.side === TOP && absY + 1 < 0) return FULL;
      if (p.side === BOTTOM && absY > 0) return FULL;
      return TRANSP;
    }
    if (p.side === TOP || p.side === BOTTOM) return FULL;
    if (p.side === RIGHT && absX > 0) return FULL;
    if (p.side === LEFT) {
      if (absX + len < 0) return FULL;
      const k = -absX;
      if (k < 0) return TRANSP;
      if (k < len) buf.fill(0, off + k, off + len);
      return CHANGED;
    }
    if (absX + len < 0) return TRANSP;
    let k = -absX;
    if (k < 0) k = 0;
    if (k >= len) return TRANSP;
    buf.fill(0, off, off + k);
    return CHANGED;
  }
  return p.flat ? lineFlat(p, buf, off, absX, absY, len) : lineSteep(p, buf, off, absX, absY, len);
}

function lineFlat(
  p: LineParam,
  buf: Uint8Array,
  off: number,
  absX: number,
  absY: number,
  len: number
): Res {
  let yAtX = (p.yxSteep * absX) >> 10;
  if (p.yxSteep > 0 ? yAtX > absY : yAtX < absY) return p.inv ? FULL : TRANSP;
  yAtX = (p.yxSteep * (absX + len)) >> 10;
  if (p.yxSteep > 0 ? yAtX < absY : yAtX > absY) return p.inv ? TRANSP : FULL;
  const xe = p.yxSteep > 0 ? (absY * 256 * p.xySteep) >> 10 : ((absY + 1) * 256 * p.xySteep) >> 10;
  const xei = xe >> 8;
  const xef = xe & 0xff;
  let pxH = xef === 0 ? 255 : 255 - (((255 - xef) * p.spx) >> 8);
  let k = xei - absX;
  let m: number;
  if (xef) {
    if (k >= 0 && k < len) {
      m = (255 - (((255 - xef) * (255 - pxH)) >> 9)) & 0xff;
      if (p.inv) m = 255 - m;
      buf[off + k] = mixMask(buf[off + k]!, m);
    }
    k++;
  }
  while (pxH > p.spx) {
    if (k >= 0 && k < len) {
      m = (pxH - (p.spx >> 1)) & 0xff;
      if (p.inv) m = 255 - m;
      buf[off + k] = mixMask(buf[off + k]!, m);
    }
    pxH -= p.spx;
    k++;
    if (k >= len) break;
  }
  if (k < len && k >= 0) {
    const xInters = (pxH * p.xySteep) >> 10;
    m = ((xInters * pxH) >> 9) & 0xff;
    if (p.yxSteep < 0) m = (255 - m) & 0xff;
    if (p.inv) m = 255 - m;
    buf[off + k] = mixMask(buf[off + k]!, m);
  }
  if (p.inv) {
    k = xei - absX;
    if (k > len) return TRANSP;
    if (k >= 0) buf.fill(0, off, off + k);
  } else {
    k++;
    if (k < 0) return TRANSP;
    if (k <= len) buf.fill(0, off + k, off + len);
  }
  return CHANGED;
}

function lineSteep(
  p: LineParam,
  buf: Uint8Array,
  off: number,
  absX: number,
  absY: number,
  len: number
): Res {
  let xAtY = (p.xySteep * absY) >> 10;
  if (p.xySteep > 0) xAtY++;
  if (xAtY < absX) return p.inv ? FULL : TRANSP;
  xAtY = (p.xySteep * absY) >> 10;
  if (xAtY > absX + len) return p.inv ? TRANSP : FULL;
  const xs = (absY * 256 * p.xySteep) >> 10;
  let xsi = xs >> 8;
  let xsf = xs & 0xff;
  const xe = ((absY + 1) * 256 * p.xySteep) >> 10;
  const xei = xe >> 8;
  const xef = xe & 0xff;
  let k = xsi - absX;
  if (xsi !== xei && p.xySteep < 0 && xsf === 0) {
    xsf = 0xff;
    xsi = xei;
    k--;
  }
  const put = (v: number) => {
    v &= 0xff;
    if (p.inv) v = 255 - v;
    buf[off + k] = mixMask(buf[off + k]!, v);
  };
  if (xsi === xei) {
    if (k >= 0 && k < len) put((xsf + xef) >> 1);
    k++;
    if (p.inv) {
      k = xsi - absX;
      if (k >= len) return TRANSP;
      if (k >= 0) buf.fill(0, off, off + k);
    } else {
      if (k > len) k = len;
      if (k === 0) return TRANSP;
      if (k > 0) buf.fill(0, off + k, off + len);
    }
  } else if (p.xySteep < 0) {
    const yInters = (xsf * -p.yxSteep) >> 10;
    if (k >= 0 && k < len) put((yInters * xsf) >> 9);
    k--;
    const xInters = ((255 - yInters) * -p.xySteep) >> 10;
    if (k >= 0 && k < len) put(255 - (((255 - yInters) * xInters) >> 9));
    k += 2;
    if (p.inv) {
      k = xsi - absX - 1;
      if (k > len) k = len;
      else if (k > 0) buf.fill(0, off, off + k);
    } else {
      if (k > len) return FULL;
      if (k >= 0) buf.fill(0, off + k, off + len);
    }
  } else {
    const yInters = ((255 - xsf) * p.yxSteep) >> 10;
    if (k >= 0 && k < len) put(255 - ((yInters * (255 - xsf)) >> 9));
    k++;
    const xInters = ((255 - yInters) * p.xySteep) >> 10;
    if (k >= 0 && k < len) put(((255 - yInters) * xInters) >> 9);
    k++;
    if (p.inv) {
      k = xsi - absX;
      if (k > len) return TRANSP;
      if (k >= 0) buf.fill(0, off, off + k);
    } else {
      if (k > len) k = len;
      if (k === 0) return TRANSP;
      if (k > 0) buf.fill(0, off + k, off + len);
    }
  }
  return CHANGED;
}

function lineMask(p1x: number, p1y: number, p2x: number, p2y: number, side: number): Mask {
  const p = lineParam(p1x, p1y, p2x, p2y, side);
  return (buf, off, x, y, len) => lineApply(p, buf, off, x, y, len);
}

/** lv_draw_mask_line_angle_init. */
function angleLine(px: number, py: number, angle: number, side: number): LineParam {
  if (angle > 180) angle -= 180;
  return lineParam(px, py, (sin(angle + 90) >> 5) + px, (sin(angle) >> 5) + py, side);
}

/** lv_draw_mask_angle_init + lv_draw_mask_angle: keeps the wedge from `start` to `end` degrees (clockwise from +x). */
function angleMask(vx: number, vy: number, start: number, end: number): Mask {
  start = Math.max(0, Math.min(359, start));
  end = Math.max(0, Math.min(359, end));
  const sl = angleLine(vx, vy, start, start < 180 ? LEFT : RIGHT);
  const el = angleLine(vx, vy, end, end < 180 ? RIGHT : LEFT);
  const clampLast = (v: number) => {
    if (start > 270 && start <= 359 && v < 0) v = 0;
    else if (start > 0 && start <= 90 && v < 0) v = 0;
    else if (start > 90 && start < 270 && v > 0) v = 0;
    if (end > 270 && end <= 359 && v < 0) v = 0;
    else if (end > 0 && end <= 90 && v < 0) v = 0;
    else if (end > 90 && end < 270 && v > 0) v = 0;
    return v;
  };
  return (buf, off, absX, absY, len) => {
    const relY = absY - vy;
    const relX = absX - vx;
    const lower = start < 180 && end < 180 && start !== 0 && end !== 0 && start > end;
    const upper = start > 180 && end > 180 && start > end;
    if (lower || upper) {
      if (lower ? absY < vy : absY > vy) return FULL;
      const endFirst = (relY * el.xySteep) >> 10;
      const startLast = clampLast(((relY + 1) * sl.xySteep) >> 10);
      const dist = (endFirst - startLast) >> 1;
      let r1: Res = FULL;
      let tmp = startLast + dist - relX;
      if (tmp > len) tmp = len;
      if (tmp > 0) {
        r1 = lineApply(lower ? sl : el, buf, off, absX, absY, tmp);
        if (r1 === TRANSP) buf.fill(0, off, off + tmp);
      }
      if (tmp > len) tmp = len;
      if (tmp < 0) tmp = 0;
      const r2 = lineApply(lower ? el : sl, buf, off + tmp, absX + tmp, absY, len - tmp);
      if (r2 === TRANSP) buf.fill(0, off + tmp, off + len);
      return r1 === r2 ? r1 : CHANGED;
    }
    let r1: Res;
    let r2: Res;
    if (start === 180) r1 = absY < vy ? FULL : UNKNOWN;
    else if (start === 0) r1 = absY < vy ? UNKNOWN : FULL;
    else if ((start < 180 && absY < vy) || (start > 180 && absY >= vy)) r1 = UNKNOWN;
    else r1 = lineApply(sl, buf, off, absX, absY, len);
    if (end === 180) r2 = absY < vy ? UNKNOWN : FULL;
    else if (end === 0) r2 = absY < vy ? FULL : UNKNOWN;
    else if ((end < 180 && absY < vy) || (end > 180 && absY >= vy)) r2 = UNKNOWN;
    else r2 = lineApply(el, buf, off, absX, absY, len);
    if (r1 === TRANSP || r2 === TRANSP) return TRANSP;
    if (r1 === UNKNOWN && r2 === UNKNOWN) return TRANSP;
    if (r1 === FULL && r2 === FULL) return FULL;
    return CHANGED;
  };
}

function withMasks<T>(ctx: Ctx, masks: Mask[], fn: () => T): T {
  const n = ctx.masks.length;
  ctx.masks.push(...masks);
  try {
    return fn();
  } finally {
    ctx.masks.length = n;
  }
}

function withClip(ctx: Ctx, clip: Area, fn: () => void): void {
  const old = ctx.clip;
  ctx.clip = clip;
  try {
    fn();
  } finally {
    ctx.clip = old;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Images (lv_draw_img.c, lv_draw_sw_img.c, lv_draw_sw_transform.c)

/** An image as the LVGL decoder sees it. cf: 4 TRUE_COLOR, 5 TRUE_COLOR_ALPHA, 10 INDEXED_8BIT. */
export interface LvImage {
  w: number;
  h: number;
  cf: 4 | 5 | 10;
  /** RGB565 per pixel (Indexed8: already looked up through the palette). */
  color: Uint16Array;
  /** Alpha per pixel (255 for TRUE_COLOR). */
  alpha: Uint8Array;
}

export interface ImgDsc {
  /** Tenths of a degree. */
  angle: number;
  zoom: number;
  pivotX: number;
  pivotY: number;
  opa: number;
  antialias: boolean;
}

const IMG_DEFAULT: ImgDsc = {
  angle: 0,
  zoom: 256,
  pivotX: 0,
  pivotY: 0,
  opa: 255,
  antialias: true,
};

/** lv_point_transform (static sin/cos cache aside). */
function pointTransform(
  x: number,
  y: number,
  angle: number,
  zoom: number,
  px: number,
  py: number
): [number, number] {
  if (angle === 0 && zoom === 256) return [x, y];
  x -= px;
  y -= py;
  if (angle === 0) return [((x * zoom) >> 8) + px, ((y * zoom) >> 8) + py];
  let a = angle;
  if (a > 3600) a -= 3600;
  if (a < 0) a += 3600;
  const lo = div(a, 10);
  const rem = a - lo * 10;
  const sinma = div(sin(lo) * (10 - rem) + sin(lo + 1) * rem, 10) >> 5;
  const cosma = div(sin(lo + 90) * (10 - rem) + sin(lo + 91) * rem, 10) >> 5;
  if (zoom === 256)
    return [((cosma * x - sinma * y) >> 10) + px, ((sinma * x + cosma * y) >> 10) + py];
  return [
    (((cosma * x - sinma * y) * zoom) >> 18) + px,
    (((sinma * x + cosma * y) * zoom) >> 18) + py,
  ];
}

/** _lv_img_buf_get_transformed_area, relative to the image origin. */
export function transformedArea(iw: number, ih: number, d: ImgDsc): Area {
  if (d.angle === 0 && d.zoom === 256) return { x1: 0, y1: 0, x2: iw - 1, y2: ih - 1 };
  const p = [
    [0, 0],
    [iw, 0],
    [0, ih],
    [iw, ih],
  ].map(([x, y]) => pointTransform(x!, y!, d.angle, d.zoom, d.pivotX, d.pivotY));
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return {
    x1: Math.min(...xs) - 2,
    x2: Math.max(...xs) + 2,
    y1: Math.min(...ys) - 2,
    y2: Math.max(...ys) + 2,
  };
}

/** lv_draw_sw_transform for one destination row `y` (image-relative), columns x1..x2. */
function transformRow(
  img: LvImage,
  d: ImgDsc,
  x1: number,
  x2: number,
  y: number,
  cbuf: Uint16Array,
  abuf: Uint8Array
): void {
  const angle = -d.angle;
  const zoom = div(256 * 256, d.zoom);
  const lo = div(angle, 10);
  const rem = angle - lo * 10;
  const sinma = div(sin(lo) * (10 - rem) + sin(lo + 1) * rem, 10) >> 5;
  const cosma = div(sin(lo + 90) * (10 - rem) + sin(lo + 91) * rem, 10) >> 5;
  const tp = (xin: number, yin: number): [number, number] => {
    if (angle === 0 && zoom === 256) return [xin * 256, yin * 256];
    xin -= d.pivotX;
    yin -= d.pivotY;
    if (angle === 0) return [xin * zoom + d.pivotX * 256, yin * zoom + d.pivotY * 256];
    if (zoom === 256)
      return [
        ((cosma * xin - sinma * yin) >> 2) + d.pivotX * 256,
        ((sinma * xin + cosma * yin) >> 2) + d.pivotY * 256,
      ];
    return [
      (((cosma * xin - sinma * yin) * zoom) >> 10) + d.pivotX * 256,
      (((sinma * xin + cosma * yin) * zoom) >> 10) + d.pivotY * 256,
    ];
  };
  const dw = x2 - x1 + 1;
  const [xs1, ys1] = tp(x1, y);
  const [xs2, ys2] = tp(x2, y);
  const xStep = dw > 1 ? div(256 * (xs2 - xs1), dw - 1) : 0;
  const yStep = dw > 1 ? div(256 * (ys2 - ys1), dw - 1) : 0;
  const xs0 = xs1 + 0x80;
  const ys0 = ys1 + 0x80;
  const { w: sw, h: sh, color, alpha } = img;
  const hasAlpha = img.cf !== 4;
  for (let x = 0; x < dw; x++) {
    const xu = xs0 + ((xStep * x) >> 8);
    const yu = ys0 + ((yStep * x) >> 8);
    const xi = xu >> 8;
    const yi = yu >> 8;
    if (xi < 0 || xi >= sw || yi < 0 || yi >= sh) {
      abuf[x] = 0;
      continue;
    }
    const base = yi * sw + xi;
    if (!d.antialias) {
      cbuf[x] = color[base]!;
      abuf[x] = alpha[base]!;
      continue;
    }
    let xf = xu & 0xff;
    let yf = yu & 0xff;
    let xn: number;
    let yn: number;
    if (xf < 0x80) {
      xn = -1;
      xf = (0x7f - xf) * 2;
    } else {
      xn = 1;
      xf = (xf - 0x80) * 2;
    }
    if (yf < 0x80) {
      yn = -1;
      yf = (0x7f - yf) * 2;
    } else {
      yn = 1;
      yf = (yf - 0x80) * 2;
    }
    if (xi + xn >= 0 && xi + xn <= sw - 1 && yi + yn >= 0 && yi + yn <= sh - 1) {
      const hor = base + xn;
      const ver = base + yn * sw;
      if (hasAlpha) {
        const ab = alpha[base]!;
        let av = alpha[ver]!;
        let ah = alpha[hor]!;
        if (av !== ab) av = ((av * yf + ab * (0x100 - yf)) >> 8) & 0xff;
        if (ah !== ab) ah = ((ah * xf + ab * (0x100 - xf)) >> 8) & 0xff;
        abuf[x] = (av + ah) >> 1;
        if (abuf[x] === 0) continue;
      } else abuf[x] = 0xff;
      const cb = color[base]!;
      const cv = color[ver]!;
      const ch = color[hor]!;
      cbuf[x] = cb === cv && cb === ch ? cb : mix(mix(ch, cb, xf), mix(cv, cb, yf), 128);
    } else {
      cbuf[x] = color[base]!;
      const a = alpha[base]!;
      if ((xi === 0 && xn < 0) || (xi === sw - 1 && xn > 0)) abuf[x] = (a * (0xff - xf)) >> 8;
      else if ((yi === 0 && yn < 0) || (yi === sh - 1 && yn > 0)) abuf[x] = (a * (0xff - yf)) >> 8;
      else abuf[x] = 0;
    }
  }
}

/** lv_draw_sw_img_decoded: draw `img` whose top-left is at `coords` (x1, y1), clipped to ctx.clip. */
function imgDecoded(ctx: Ctx, d: ImgDsc, coords: Area, img: LvImage): void {
  const transform = d.angle !== 0 || d.zoom !== 256;
  const ba = ctx.clip;
  const bw = w(ba);
  if (!ctx.masks.length && !transform && img.cf === 4) {
    blend(ctx, { area: coords, opa: d.opa, src: img.color, srcArea: coords });
    return;
  }
  const cbuf = new Uint16Array(bw);
  const abuf = new Uint8Array(bw);
  const rowArea = { x1: ba.x1, x2: ba.x2, y1: 0, y2: 0 };
  for (let y = ba.y1; y <= ba.y2; y++) {
    const ty = y - coords.y1;
    if (transform) transformRow(img, d, ba.x1 - coords.x1, ba.x2 - coords.x1, ty, cbuf, abuf);
    else {
      const o = ty * img.w + (ba.x1 - coords.x1);
      cbuf.set(img.color.subarray(o, o + bw));
      abuf.set(img.alpha.subarray(o, o + bw));
    }
    let res: Res = CHANGED;
    if (ctx.masks.length) {
      const r = applyMasks(ctx, abuf, 0, ba.x1, y, bw);
      if (r === TRANSP) abuf.fill(0);
    }
    rowArea.y1 = rowArea.y2 = y;
    if (!transform && img.cf === 4 && !ctx.masks.length) res = FULL;
    blend(ctx, {
      area: rowArea,
      opa: d.opa,
      src: cbuf,
      srcArea: rowArea,
      mask: abuf,
      maskArea: rowArea,
      maskRes: res,
    });
  }
}

/** lv_draw_img (decode_and_draw): `coords` is the untransformed image rectangle. */
export function drawImg(ctx: Ctx, img: LvImage, coords: Area, dsc: Partial<ImgDsc> = {}): void {
  const d = { ...IMG_DEFAULT, ...dsc };
  if (d.opa <= OPA_MIN) return;
  if (img.cf === 10) {
    // Indexed images are decoded line by line as TRUE_COLOR_ALPHA rows, never transformed.
    const com = intersect(ctx.clip, coords);
    if (!com) return;
    const lw = w(com);
    const row: LvImage = {
      w: lw,
      h: 1,
      cf: 5,
      color: new Uint16Array(lw),
      alpha: new Uint8Array(lw),
    };
    const clipOri = ctx.clip;
    for (let y = com.y1; y <= com.y2; y++) {
      const line = { x1: com.x1, x2: com.x2, y1: y, y2: y };
      const ml = intersect(clipOri, line);
      if (!ml) continue;
      const o = (y - coords.y1) * img.w + (com.x1 - coords.x1);
      row.color.set(img.color.subarray(o, o + lw));
      row.alpha.set(img.alpha.subarray(o, o + lw));
      withClip(ctx, ml, () => imgDecoded(ctx, d, line, row));
    }
    return;
  }
  let rot = coords;
  if (d.angle || d.zoom !== 256) {
    const t = transformedArea(w(coords), h(coords), d);
    rot = {
      x1: t.x1 + coords.x1,
      y1: t.y1 + coords.y1,
      x2: t.x2 + coords.x1,
      y2: t.y2 + coords.y1,
    };
  }
  const com = intersect(ctx.clip, rot);
  if (com) withClip(ctx, com, () => imgDecoded(ctx, d, coords, img));
}

// ---------------------------------------------------------------------------------------------------------------
// Rectangles (lv_draw_sw_rect.c: draw_bg + draw_bg_img; no border, shadow or outline is ever set by the firmware)

export const RADIUS_CIRCLE = 0x7fff;

export interface RectDsc {
  radius?: number;
  bgColor?: number;
  bgOpa?: number;
  bgImg?: LvImage;
  bgImgOpa?: number;
  bgImgTiled?: boolean;
}

export function drawRect(ctx: Ctx, dsc: RectDsc, coords: Area): void {
  drawBg(ctx, dsc, coords);
  drawBgImg(ctx, dsc, coords);
}

function drawBg(ctx: Ctx, dsc: RectDsc, bg: Area): void {
  const bgOpa = dsc.bgOpa ?? 0;
  if (bgOpa <= OPA_MIN) return;
  const clipped = intersect(bg, ctx.clip);
  if (!clipped) return;
  const color = dsc.bgColor ?? 0;
  const radius = dsc.radius ?? 0;
  const maskAny = ctx.masks.length > 0;
  if (!maskAny && radius === 0) {
    blend(ctx, { area: bg, opa: bgOpa, color });
    return;
  }
  const opa = bgOpa >= OPA_MAX ? 255 : bgOpa;
  const rout = Math.min(radius, Math.min(w(bg), h(bg)) >> 1);
  const cw = w(clipped);
  const mask = new Uint8Array(cw);
  withMasks(ctx, [radiusMask(bg, rout, false)], () => {
    const area = { x1: clipped.x1, x2: clipped.x2, y1: 0, y2: 0 };
    const row = (y: number) => {
      area.y1 = area.y2 = y;
      mask.fill(opa);
      let res = applyMasks(ctx, mask, 0, clipped.x1, y, cw);
      if (res === FULL) res = CHANGED;
      blend(ctx, { area, opa: 255, color, mask, maskArea: area, maskRes: res });
    };
    if (maskAny) {
      for (let y = clipped.y1; y <= clipped.y2; y++) row(y);
      return;
    }
    for (let i = 0; i < rout; i++) {
      const top = bg.y1 + i;
      const bottom = bg.y2 - i;
      if (top < clipped.y1 && bottom > clipped.y2) continue;
      if (top >= clipped.y1) row(top);
      if (bottom <= clipped.y2) row(bottom);
    }
    blend(ctx, {
      area: { x1: clipped.x1, x2: clipped.x2, y1: bg.y1 + rout, y2: bg.y2 - rout },
      opa,
      color,
    });
  });
}

function drawBgImg(ctx: Ctx, dsc: RectDsc, coords: Area): void {
  const img = dsc.bgImg;
  if (!img || (dsc.bgImgOpa ?? 255) <= OPA_MIN) return;
  const clip = intersect(coords, ctx.clip);
  if (!clip) return;
  const opa = dsc.bgImgOpa ?? 255;
  withClip(ctx, clip, () => {
    if (!dsc.bgImgTiled) {
      const x1 = coords.x1 + div(w(coords), 2) - div(img.w, 2);
      const y1 = coords.y1 + div(h(coords), 2) - div(img.h, 2);
      drawImg(ctx, img, { x1, y1, x2: x1 + img.w - 1, y2: y1 + img.h - 1 }, { opa });
      return;
    }
    for (let y1 = coords.y1; y1 <= coords.y2; y1 += img.h)
      for (let x1 = coords.x1; x1 <= coords.x2; x1 += img.w)
        drawImg(ctx, img, { x1, y1, x2: x1 + img.w - 1, y2: y1 + img.h - 1 }, { opa });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Arcs (lv_draw_sw_arc.c)

export interface ArcDsc {
  width: number;
  color?: number;
  img?: LvImage;
  rounded: boolean;
  opa?: number;
}

function roundedArea(angle: number, radius: number, thickness: number): Area {
  thickness &= 0xff;
  const half = thickness >> 1;
  const corr = thickness & 1 ? 0 : 1;
  let cx = ((radius - half) * sin(90 - angle)) >> 7;
  let cy = ((radius - half) * sin(angle)) >> 7;
  const r = { x1: 0, y1: 0, x2: 0, y2: 0 };
  if (cx > 0) {
    cx = (cx - 127) >> 8;
    r.x1 = cx - half + corr;
    r.x2 = cx + half;
  } else {
    cx = (cx + 127) >> 8;
    r.x1 = cx - half;
    r.x2 = cx + half - corr;
  }
  if (cy > 0) {
    cy = (cy - 127) >> 8;
    r.y1 = cy - half + corr;
    r.y2 = cy + half;
  } else {
    cy = (cy + 127) >> 8;
    r.y1 = cy - half;
    r.y2 = cy + half - corr;
  }
  return r;
}

/** lv_draw_arc: `start`/`end` in degrees, clockwise from 3 o'clock. */
export function drawArc(
  ctx: Ctx,
  dsc: ArcDsc,
  cx: number,
  cy: number,
  radius: number,
  start: number,
  end: number
): void {
  const opa = dsc.opa ?? 255;
  if (opa <= OPA_MIN || dsc.width === 0 || start === end) return;
  const width = Math.min(dsc.width, radius);
  const cir: RectDsc = dsc.img
    ? { bgOpa: 0, bgImg: dsc.img, bgImgOpa: opa }
    : { bgOpa: opa, bgColor: dsc.color ?? 0 };
  const out = { x1: cx - radius, y1: cy - radius, x2: cx + radius - 1, y2: cy + radius - 1 };
  const inn = {
    x1: out.x1 + dsc.width,
    y1: out.y1 + dsc.width,
    x2: out.x2 - dsc.width,
    y2: out.y2 - dsc.width,
  };
  const ring: Mask[] = [];
  if (w(inn) > 0 && h(inn) > 0) ring.push(radiusMask(inn, RADIUS_CIRCLE, true));
  ring.push(radiusMask(out, RADIUS_CIRCLE, false));
  if (start + 360 === end || start === end + 360) {
    withMasks(ctx, ring, () => drawRect(ctx, { ...cir, radius: RADIUS_CIRCLE }, out));
    return;
  }
  while (start >= 360) start -= 360;
  while (end >= 360) end -= 360;
  const gap = end > start ? 360 - (end - start) : start - end;
  const clipOri = ctx.clip;
  withMasks(ctx, [...ring, angleMask(cx, cy, start, end)], () => {
    if (gap > 60 && radius > 10) {
      const q = {
        cx,
        cy,
        r: radius,
        w: width,
        start,
        end,
        sq: div(start, 90) & 3,
        eq: div(end, 90) & 3,
      };
      for (const quarter of [quarter0, quarter1, quarter2, quarter3])
        for (const a of quarter(q)) {
          const c = intersect(a, clipOri);
          if (c) withClip(ctx, c, () => drawRect(ctx, cir, out));
        }
    } else drawRect(ctx, cir, out);
  });
  if (dsc.rounded)
    for (const angle of [start, end]) {
      const ra = roundedArea(angle, radius, width);
      const round = { x1: ra.x1 + cx, x2: ra.x2 + cx, y1: ra.y1 + cy, y2: ra.y2 + cy };
      const c = intersect(clipOri, round);
      if (c)
        withMasks(ctx, [radiusMask(round, RADIUS_CIRCLE, false)], () =>
          withClip(ctx, c, () => drawRect(ctx, cir, out))
        );
    }
}

interface Quarter {
  cx: number;
  cy: number;
  r: number;
  w: number;
  start: number;
  end: number;
  sq: number;
  eq: number;
}

// The four draw_quarter_N functions: each returns the clip areas it draws the ring through.
const ss = (a: number, r: number) => (sin(a) * r) >> 15;
const cc = (a: number, r: number) => (sin(a + 90) * r) >> 15;

function quarter0(q: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = q;
  if (sq === 0 && eq === 0 && s < e)
    return [{ y1: cy + ss(s, r - t), x2: cx + cc(s, r), y2: cy + ss(e, r), x1: cx + cc(e, r - t) }];
  if (sq === 0 || eq === 0) {
    const out: Area[] = [];
    if (sq === 0) out.push({ x1: cx, y2: cy + r, y1: cy + ss(s, r - t), x2: cx + cc(s, r) });
    if (eq === 0) out.push({ x2: cx + r, y1: cy, y2: cy + ss(e, r), x1: cx + cc(e, r - t) });
    return out;
  }
  if (
    (sq === eq && sq !== 0 && e < s) ||
    (sq === 2 && eq === 1) ||
    (sq === 3 && eq === 2) ||
    (sq === 3 && eq === 1)
  )
    return [{ x1: cx, y1: cy, x2: cx + r, y2: cy + r }];
  return [];
}

function quarter1(q: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = q;
  if (sq === 1 && eq === 1 && s < e)
    return [{ y2: cy + ss(s, r), x2: cx + cc(s, r - t), y1: cy + ss(e, r - t), x1: cx + cc(e, r) }];
  if (sq === 1 || eq === 1) {
    const out: Area[] = [];
    if (sq === 1) out.push({ x1: cx - r, y1: cy, y2: cy + ss(s, r), x2: cx + cc(s, r - t) });
    if (eq === 1) out.push({ x2: cx - 1, y2: cy + r, y1: cy + ss(e, r - t), x1: cx + cc(e, r) });
    return out;
  }
  if (
    (sq === eq && sq !== 1 && e < s) ||
    (sq === 0 && eq === 2) ||
    (sq === 0 && eq === 3) ||
    (sq === 3 && eq === 2)
  )
    return [{ x1: cx - r, y1: cy, x2: cx - 1, y2: cy + r }];
  return [];
}

function quarter2(q: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = q;
  if (sq === 2 && eq === 2 && s < e)
    return [{ x1: cx + cc(s, r), y2: cy + ss(s, r - t), y1: cy + ss(e, r), x2: cx + cc(e, r - t) }];
  if (sq === 2 || eq === 2) {
    const out: Area[] = [];
    if (sq === 2) out.push({ x2: cx - 1, y1: cy - r, x1: cx + cc(s, r), y2: cy + ss(s, r - t) });
    if (eq === 2) out.push({ x1: cx - r, y2: cy - 1, x2: cx + cc(e, r - t), y1: cy + ss(e, r) });
    return out;
  }
  if (
    (sq === eq && sq !== 2 && e < s) ||
    (sq === 0 && eq === 3) ||
    (sq === 1 && eq === 3) ||
    (sq === 1 && eq === 0)
  )
    return [{ x1: cx - r, y1: cy - r, x2: cx - 1, y2: cy - 1 }];
  return [];
}

function quarter3(q: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = q;
  if (sq === 3 && eq === 3 && s < e)
    return [{ x1: cx + cc(s, r - t), y1: cy + ss(s, r), x2: cx + cc(e, r), y2: cy + ss(e, r - t) }];
  if (sq === 3 || eq === 3) {
    const out: Area[] = [];
    if (sq === 3) out.push({ x2: cx + r, y2: cy - 1, x1: cx + cc(s, r - t), y1: cy + ss(s, r) });
    if (eq === 3) out.push({ x1: cx, y1: cy - r, x2: cx + cc(e, r), y2: cy + ss(e, r - t) });
    return out;
  }
  if (
    (sq === eq && sq !== 3 && e < s) ||
    (sq === 2 && eq === 0) ||
    (sq === 1 && eq === 0) ||
    (sq === 2 && eq === 1)
  )
    return [{ x1: cx, y1: cy - r, x2: cx + r, y2: cy - 1 }];
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Lines (lv_draw_sw_line.c), without dashes (the firmware never sets them)

export interface LineDsc {
  width: number;
  color: number;
  opa?: number;
  roundStart: boolean;
  roundEnd: boolean;
}

const WCORR = [
  128, 128, 128, 129, 129, 130, 130, 131, 132, 133, 134, 135, 137, 138, 140, 141, 143, 145, 147,
  149, 151, 153, 155, 158, 160, 162, 165, 167, 170, 173, 175, 178, 181,
];

export function drawLine(
  ctx: Ctx,
  d: LineDsc,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  const opa = d.opa ?? 255;
  if (d.width === 0 || opa <= OPA_MIN) return;
  if (x1 === x2 && y1 === y2) return;
  const hw = div(d.width, 2);
  const clip = intersect(
    {
      x1: Math.min(x1, x2) - hw,
      x2: Math.max(x1, x2) + hw,
      y1: Math.min(y1, y2) - hw,
      y2: Math.max(y1, y2) + hw,
    },
    ctx.clip
  );
  if (!clip) return;
  withClip(ctx, clip, () => {
    const lw = d.width - 1;
    const h0 = lw >> 1;
    const h1 = h0 + (lw & 1);
    if (y1 === y2)
      fillMasked(
        ctx,
        { x1: Math.min(x1, x2), x2: Math.max(x1, x2) - 1, y1: y1 - h1, y2: y1 + h0 },
        d.color,
        opa
      );
    else if (x1 === x2)
      fillMasked(
        ctx,
        { x1: x1 - h1, x2: x1 + h0, y1: Math.min(y1, y2), y2: Math.max(y1, y2) - 1 },
        d.color,
        opa
      );
    else lineSkew(ctx, d, opa, x1, y1, x2, y2);
    if (d.roundStart || d.roundEnd) {
      const r = d.width >> 1;
      const rc = d.width & 1 ? 0 : 1;
      const cap = (x: number, y: number) =>
        drawRect(
          ctx,
          { radius: RADIUS_CIRCLE, bgColor: d.color, bgOpa: opa },
          {
            x1: x - r,
            y1: y - r,
            x2: x + r - rc,
            y2: y + r - rc,
          }
        );
      if (d.roundStart) cap(x1, y1);
      if (d.roundEnd) cap(x2, y2);
    }
  });
}

/** Fill an area through the active masks, row by row (simple fill when there are none). */
function fillMasked(ctx: Ctx, area: Area, color: number, opa: number): void {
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
    const res = applyMasks(ctx, mask, 0, a.x1, y, len);
    blend(ctx, { area: row, opa, color, mask, maskArea: row, maskRes: res });
  }
}

function lineSkew(
  ctx: Ctx,
  d: LineDsc,
  opa: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): void {
  const [p1x, p1y, p2x, p2y] = ay < by ? [ax, ay, bx, by] : [bx, by, ax, ay];
  const xd = p2x - p1x;
  const yd = p2y - p1y;
  const flat = Math.abs(xd) > Math.abs(yd);
  const wi = flat ? div(Math.abs(yd) << 5, Math.abs(xd)) : div(Math.abs(xd) << 5, Math.abs(yd));
  const lw = (d.width * WCORR[wi]! + 63) >> 7;
  const h0 = lw >> 1;
  const h1 = h0 + (lw & 1);
  const area = intersect(
    {
      x1: Math.min(p1x, p2x) - lw,
      x2: Math.max(p1x, p2x) + lw,
      y1: Math.min(p1y, p2y) - lw,
      y2: Math.max(p1y, p2y) + lw,
    },
    ctx.clip
  );
  if (!area) return;
  const masks: Mask[] = [];
  if (flat) {
    if (xd > 0) {
      masks.push(
        lineMask(p1x, p1y - h0, p2x, p2y - h0, LEFT),
        lineMask(p1x, p1y + h1, p2x, p2y + h1, RIGHT)
      );
    } else {
      masks.push(
        lineMask(p1x, p1y + h1, p2x, p2y + h1, LEFT),
        lineMask(p1x, p1y - h0, p2x, p2y - h0, RIGHT)
      );
    }
  } else {
    masks.push(
      lineMask(p1x + h1, p1y, p2x + h1, p2y, LEFT),
      lineMask(p1x - h0, p1y, p2x - h0, p2y, RIGHT)
    );
  }
  masks.push(
    lineMask(p1x, p1y, p1x - yd, p1y + xd, BOTTOM),
    lineMask(p2x, p2y, p2x - yd, p2y + xd, TOP)
  );
  withMasks(ctx, masks, () => fillMasked(ctx, area, d.color, opa));
}

// ---------------------------------------------------------------------------------------------------------------
// Text (lv_draw_label.c, lv_draw_sw_letter.c, lv_txt.c)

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
