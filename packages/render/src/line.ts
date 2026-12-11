import {
  OPA_MIN,
  div,
  fillMasked,
  intersect,
  withClip,
  withMasks,
  type Area,
  type Ctx,
  type Mask,
} from './core.ts';
import { BOTTOM, LEFT, RIGHT, TOP, lineMask } from './mask-line.ts';
import { RADIUS_CIRCLE, drawRect } from './rect.ts';

export interface LineDsc {
  width: number;
  color: number;
  opa?: number;
  roundStart: boolean;
  roundEnd: boolean;
}

/** wcorr: widens a skewed line by its slope so it looks as thick as a straight one (128 = ×1). */
const WCORR = [
  128, 128, 128, 129, 129, 130, 130, 131, 132, 133, 134, 135, 137, 138, 140, 141, 143, 145, 147,
  149, 151, 153, 155, 158, 160, 162, 165, 167, 170, 173, 175, 178, 181,
];

/** The rows a level line fills, or the columns of an upright one: `width` of them centred on it, its far end left out. */
function straightLineArea(width: number, x1: number, y1: number, x2: number, y2: number): Area {
  const lw = width - 1;
  const h0 = lw >> 1;
  const h1 = h0 + (lw & 1);
  return y1 === y2
    ? { x1: Math.min(x1, x2), x2: Math.max(x1, x2) - 1, y1: y1 - h1, y2: y1 + h0 }
    : { x1: x1 - h1, x2: x1 + h0, y1: Math.min(y1, y2), y2: Math.max(y1, y2) - 1 };
}

/** The clip lv_draw_sw_line draws a line in: its end points' box, widened by half its width. */
function lineClip(width: number, x1: number, y1: number, x2: number, y2: number): Area {
  const hw = div(width, 2);
  return {
    x1: Math.min(x1, x2) - hw,
    x2: Math.max(x1, x2) + hw,
    y1: Math.min(y1, y2) - hw,
    y2: Math.max(y1, y2) + hw,
  };
}

/** The box a line of `dsc` from (x1, y1) to (x2, y2) draws in, or `null` when it draws nothing. */
export function lineBox(dsc: LineDsc, x1: number, y1: number, x2: number, y2: number): Area | null {
  if (dsc.width === 0 || (x1 === x2 && y1 === y2)) return null;
  const straight = x1 === x2 || y1 === y2;
  return straight && !dsc.roundStart && !dsc.roundEnd
    ? straightLineArea(dsc.width, x1, y1, x2, y2)
    : lineClip(dsc.width, x1, y1, x2, y2);
}

/** lv_draw_sw_line (lv_draw_sw_line.c), without dashes: the firmware never sets them. */
export function drawLine(
  ctx: Ctx,
  dsc: LineDsc,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  const opa = dsc.opa ?? 255;
  if (dsc.width === 0 || opa <= OPA_MIN) return;
  if (x1 === x2 && y1 === y2) return;
  const clip = intersect(lineClip(dsc.width, x1, y1, x2, y2), ctx.clip);
  if (!clip) return;
  withClip(ctx, clip, () => {
    if (x1 === x2 || y1 === y2)
      fillMasked(ctx, straightLineArea(dsc.width, x1, y1, x2, y2), dsc.color, opa);
    else lineSkew(ctx, dsc, opa, x1, y1, x2, y2);
    if (dsc.roundStart || dsc.roundEnd) {
      const capRadius = dsc.width >> 1;
      const evenWidthCorrection = dsc.width & 1 ? 0 : 1;
      const cap = (x: number, y: number) =>
        drawRect(
          ctx,
          { radius: RADIUS_CIRCLE, bgColor: dsc.color, bgOpa: opa },
          {
            x1: x - capRadius,
            y1: y - capRadius,
            x2: x + capRadius - evenWidthCorrection,
            y2: y + capRadius - evenWidthCorrection,
          }
        );
      if (dsc.roundStart) cap(x1, y1);
      if (dsc.roundEnd) cap(x2, y2);
    }
  });
}

/** draw_line_skew: a sloped line as the area between two side masks and two end masks. */
function lineSkew(
  ctx: Ctx,
  dsc: LineDsc,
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
  const slopeIndex = flat
    ? div(Math.abs(yd) << 5, Math.abs(xd))
    : div(Math.abs(xd) << 5, Math.abs(yd));
  const lw = (dsc.width * WCORR[slopeIndex]! + 63) >> 7;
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
  withMasks(ctx, masks, () => fillMasked(ctx, area, dsc.color, opa));
}
