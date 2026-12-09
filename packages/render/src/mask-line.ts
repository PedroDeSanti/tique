import { CHANGED, FULL, TRANSP, UNKNOWN, div, mixMask, sin, type Mask, type Res } from './core.ts';

export const LEFT = 0;
export const RIGHT = 1;
export const TOP = 2;
export const BOTTOM = 3;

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

/** lv_draw_mask_line_points_init (lv_draw_mask.c). */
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

/** lv_draw_mask_line (lv_draw_mask.c). */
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

/** line_mask_flat: the line is closer to horizontal than to vertical. */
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

/** line_mask_steep: the line is closer to vertical than to horizontal. */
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
  /** Clear past the edge pixels: left of them when inverted (TRANSP from `k >= last`), else right of them. */
  const tail = (last: number): Res => {
    if (p.inv) {
      k = xsi - absX;
      if (k >= last) return TRANSP;
      if (k >= 0) buf.fill(0, off, off + k);
    } else {
      if (k > len) k = len;
      if (k === 0) return TRANSP;
      if (k > 0) buf.fill(0, off + k, off + len);
    }
    return CHANGED;
  };
  if (xsi === xei) {
    if (k >= 0 && k < len) put((xsf + xef) >> 1);
    k++;
    return tail(len);
  }
  if (p.xySteep < 0) {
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
    return tail(len + 1);
  }
  return CHANGED;
}

/** A mask keeping the `side` of the line through (p1x, p1y) and (p2x, p2y). */
export function lineMask(p1x: number, p1y: number, p2x: number, p2y: number, side: number): Mask {
  const p = lineParam(p1x, p1y, p2x, p2y, side);
  return (buf, off, x, y, len) => lineApply(p, buf, off, x, y, len);
}

/** lv_draw_mask_line_angle_init (lv_draw_mask.c). */
function angleLine(px: number, py: number, angle: number, side: number): LineParam {
  if (angle > 180) angle -= 180;
  return lineParam(px, py, (sin(angle + 90) >> 5) + px, (sin(angle) >> 5) + py, side);
}

/** lv_draw_mask_angle_init + lv_draw_mask_angle (lv_draw_mask.c): keeps the wedge from `start` to `end` degrees (clockwise from +x). */
export function angleMask(vx: number, vy: number, start: number, end: number): Mask {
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
