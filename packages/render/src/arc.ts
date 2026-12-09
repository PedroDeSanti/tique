// Arcs: lv_draw_sw_arc.c.
import {
  OPA_MIN,
  div,
  h,
  intersect,
  sin,
  w,
  withClip,
  withMasks,
  type Area,
  type Ctx,
  type Mask,
} from './core.ts';
import type { LvImage } from './img.ts';
import { angleMask } from './mask-line.ts';
import { radiusMask } from './mask-radius.ts';
import { RADIUS_CIRCLE, drawRect, type RectDsc } from './rect.ts';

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
