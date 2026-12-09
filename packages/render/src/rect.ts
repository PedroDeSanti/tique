import {
  CHANGED,
  FULL,
  OPA_MAX,
  OPA_MIN,
  blend,
  box,
  div,
  areaHeight,
  intersect,
  maskRow,
  areaWidth,
  withClip,
  withMasks,
  type Area,
  type Ctx,
} from './core.ts';
import { drawImg, type LvImage } from './img.ts';
import { radiusMask } from './mask-radius.ts';

/** LV_RADIUS_CIRCLE. */
export const RADIUS_CIRCLE = 0x7fff;

export interface RectDsc {
  radius?: number;
  bgColor?: number;
  bgOpa?: number;
  bgImg?: LvImage;
  bgImgOpa?: number;
  bgImgTiled?: boolean;
}

/**
 * lv_draw_sw_rect (lv_draw_sw_rect.c): the background colour, then the background image. The firmware never sets a
 * border, shadow or outline, so those passes are left out.
 */
export function drawRect(ctx: Ctx, dsc: RectDsc, coords: Area): void {
  drawBg(ctx, dsc, coords);
  drawBgImg(ctx, dsc, coords);
}

/**
 * draw_bg: the background colour through a radius mask. With no other mask active only the rounded rows go through
 * it, and the rows between them are one plain fill.
 */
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
  const rout = Math.min(radius, Math.min(areaWidth(bg), areaHeight(bg)) >> 1);
  const cw = areaWidth(clipped);
  const mask = new Uint8Array(cw);
  withMasks(ctx, [radiusMask(bg, rout, false)], () => {
    const area = { x1: clipped.x1, x2: clipped.x2, y1: 0, y2: 0 };
    const row = (y: number) => {
      area.y1 = area.y2 = y;
      mask.fill(opa);
      let res = maskRow(ctx, mask, 0, clipped.x1, y, cw);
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

/** draw_bg_img: the background image centred in `coords`, or tiled over it from the top-left. */
function drawBgImg(ctx: Ctx, dsc: RectDsc, coords: Area): void {
  const img = dsc.bgImg;
  if (!img || (dsc.bgImgOpa ?? 255) <= OPA_MIN) return;
  const clip = intersect(coords, ctx.clip);
  if (!clip) return;
  const opa = dsc.bgImgOpa ?? 255;
  withClip(ctx, clip, () => {
    if (!dsc.bgImgTiled) {
      const x1 = coords.x1 + div(areaWidth(coords), 2) - div(img.w, 2);
      const y1 = coords.y1 + div(areaHeight(coords), 2) - div(img.h, 2);
      drawImg(ctx, img, box(x1, y1, img.w, img.h), { opa });
      return;
    }
    for (let y1 = coords.y1; y1 <= coords.y2; y1 += img.h)
      for (let x1 = coords.x1; x1 <= coords.x2; x1 += img.w)
        drawImg(ctx, img, box(x1, y1, img.w, img.h), { opa });
  });
}
