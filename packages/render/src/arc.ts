import {
  OPA_MIN,
  box,
  div,
  areaHeight,
  intersect,
  sin,
  areaWidth,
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

/** get_rounded_area: the box of the round cap at `angle`, relative to the arc centre. */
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

/** lv_draw_arc + lv_draw_sw_arc (lv_draw_sw_arc.c): `start`/`end` in degrees, clockwise from 3 o'clock. */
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
  const ringDsc: RectDsc = dsc.img
    ? { bgOpa: 0, bgImg: dsc.img, bgImgOpa: opa }
    : { bgOpa: opa, bgColor: dsc.color ?? 0 };
  const outer = box(cx - radius, cy - radius, 2 * radius, 2 * radius);
  const inner = {
    x1: outer.x1 + dsc.width,
    y1: outer.y1 + dsc.width,
    x2: outer.x2 - dsc.width,
    y2: outer.y2 - dsc.width,
  };
  const ring: Mask[] = [];
  if (areaWidth(inner) > 0 && areaHeight(inner) > 0)
    ring.push(radiusMask(inner, RADIUS_CIRCLE, true));
  ring.push(radiusMask(outer, RADIUS_CIRCLE, false));
  const isFullCircle = start + 360 === end || start === end + 360;
  if (isFullCircle) {
    withMasks(ctx, ring, () => drawRect(ctx, { ...ringDsc, radius: RADIUS_CIRCLE }, outer));
    return;
  }
  while (start >= 360) start -= 360;
  while (end >= 360) end -= 360;
  const gap = end > start ? 360 - (end - start) : start - end;
  const clipOri = ctx.clip;
  withMasks(ctx, [...ring, angleMask(cx, cy, start, end)], () => {
    if (gap > 60 && radius > 10) {
      const quarter = {
        cx,
        cy,
        r: radius,
        w: width,
        start,
        end,
        sq: div(start, 90) & 3,
        eq: div(end, 90) & 3,
      };
      for (const drawQuarter of [drawQuarter0, drawQuarter1, drawQuarter2, drawQuarter3])
        for (const quarterClip of drawQuarter(quarter)) {
          const clip = intersect(quarterClip, clipOri);
          if (clip) withClip(ctx, clip, () => drawRect(ctx, ringDsc, outer));
        }
    } else drawRect(ctx, ringDsc, outer);
  });
  if (dsc.rounded)
    for (const angle of [start, end]) {
      const cap = roundedArea(angle, radius, width);
      const round = { x1: cap.x1 + cx, x2: cap.x2 + cx, y1: cap.y1 + cy, y2: cap.y2 + cy };
      const clip = intersect(clipOri, round);
      if (clip)
        withMasks(ctx, [radiusMask(round, RADIUS_CIRCLE, false)], () =>
          withClip(ctx, clip, () => drawRect(ctx, ringDsc, outer))
        );
    }
}

/**
 * The arguments of LVGL's draw_quarter_0..3: each of those returns the clip areas it draws the ring through, for the
 * quarter of the circle it owns. `sq`/`eq` are the quarters the start and end angles fall in.
 */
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

/** Offset along y of the point at `angle` degrees on a circle of `radius` (LV_TRIGO_SHIFT 15). */
const yAt = (angle: number, radius: number) => (sin(angle) * radius) >> 15;
/** Offset along x of the point at `angle` degrees on a circle of `radius`. */
const xAt = (angle: number, radius: number) => (sin(angle + 90) * radius) >> 15;

function drawQuarter0(quarter: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = quarter;
  if (sq === 0 && eq === 0 && s < e)
    return [
      { y1: cy + yAt(s, r - t), x2: cx + xAt(s, r), y2: cy + yAt(e, r), x1: cx + xAt(e, r - t) },
    ];
  if (sq === 0 || eq === 0) {
    const out: Area[] = [];
    if (sq === 0) out.push({ x1: cx, y2: cy + r, y1: cy + yAt(s, r - t), x2: cx + xAt(s, r) });
    if (eq === 0) out.push({ x2: cx + r, y1: cy, y2: cy + yAt(e, r), x1: cx + xAt(e, r - t) });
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

function drawQuarter1(quarter: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = quarter;
  if (sq === 1 && eq === 1 && s < e)
    return [
      { y2: cy + yAt(s, r), x2: cx + xAt(s, r - t), y1: cy + yAt(e, r - t), x1: cx + xAt(e, r) },
    ];
  if (sq === 1 || eq === 1) {
    const out: Area[] = [];
    if (sq === 1) out.push({ x1: cx - r, y1: cy, y2: cy + yAt(s, r), x2: cx + xAt(s, r - t) });
    if (eq === 1) out.push({ x2: cx - 1, y2: cy + r, y1: cy + yAt(e, r - t), x1: cx + xAt(e, r) });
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

function drawQuarter2(quarter: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = quarter;
  if (sq === 2 && eq === 2 && s < e)
    return [
      { x1: cx + xAt(s, r), y2: cy + yAt(s, r - t), y1: cy + yAt(e, r), x2: cx + xAt(e, r - t) },
    ];
  if (sq === 2 || eq === 2) {
    const out: Area[] = [];
    if (sq === 2) out.push({ x2: cx - 1, y1: cy - r, x1: cx + xAt(s, r), y2: cy + yAt(s, r - t) });
    if (eq === 2) out.push({ x1: cx - r, y2: cy - 1, x2: cx + xAt(e, r - t), y1: cy + yAt(e, r) });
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

function drawQuarter3(quarter: Quarter): Area[] {
  const { cx, cy, r, w: t, start: s, end: e, sq, eq } = quarter;
  if (sq === 3 && eq === 3 && s < e)
    return [
      { x1: cx + xAt(s, r - t), y1: cy + yAt(s, r), x2: cx + xAt(e, r), y2: cy + yAt(e, r - t) },
    ];
  if (sq === 3 || eq === 3) {
    const out: Area[] = [];
    if (sq === 3) out.push({ x2: cx + r, y2: cy - 1, x1: cx + xAt(s, r - t), y1: cy + yAt(s, r) });
    if (eq === 3) out.push({ x1: cx, y1: cy - r, x2: cx + xAt(e, r), y2: cy + yAt(e, r - t) });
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
