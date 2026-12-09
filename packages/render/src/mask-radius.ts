// Radius masks: lv_draw_mask.c (circ_calc_aa4, lv_draw_mask_radius).
import { CHANGED, FULL, TRANSP, mixMask, w, h, type Area, type Mask } from './core.ts';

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
