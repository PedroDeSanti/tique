// Rectangles: lv_draw_sw_rect.c (draw_bg + draw_bg_img; no border, shadow or outline is ever set by the firmware).
import {
  CHANGED,
  FULL,
  OPA_MAX,
  OPA_MIN,
  applyMasks,
  blend,
  div,
  h,
  intersect,
  w,
  withClip,
  withMasks,
  type Area,
  type Ctx,
} from './core.ts';
import { drawImg, type LvImage } from './img.ts';
import { radiusMask } from './mask-radius.ts';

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
