import {
  CHANGED,
  FULL,
  OPA_MIN,
  blend,
  div,
  areaHeight,
  box,
  intersect,
  maskRow,
  mix,
  sin,
  areaWidth,
  withClip,
  type Area,
  type Ctx,
  type Res,
} from './core.ts';

/** lv_img_cf_t values the firmware's images use. */
export const CF_TRUE_COLOR = 4;
export const CF_TRUE_COLOR_ALPHA = 5;
export const CF_INDEXED_8BIT = 10;
/** LV_IMG_ZOOM_NONE. */
const ZOOM_NONE = 256;

/** An image as the LVGL decoder sees it. */
export interface LvImage {
  w: number;
  h: number;
  cf: typeof CF_TRUE_COLOR | typeof CF_TRUE_COLOR_ALPHA | typeof CF_INDEXED_8BIT;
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
  zoom: ZOOM_NONE,
  pivotX: 0,
  pivotY: 0,
  opa: 255,
  antialias: true,
};

const isTransformed = (dsc: ImgDsc) => dsc.angle !== 0 || dsc.zoom !== ZOOM_NONE;

/** sin and cos of `tenths` tenths of a degree, interpolated between whole degrees, as ±1024. */
function sinCos10(tenths: number): [number, number] {
  const lo = div(tenths, 10);
  const rem = tenths - lo * 10;
  return [
    div(sin(lo) * (10 - rem) + sin(lo + 1) * rem, 10) >> 5,
    div(sin(lo + 90) * (10 - rem) + sin(lo + 91) * rem, 10) >> 5,
  ];
}

/** lv_point_transform (static sin/cos cache aside). */
function pointTransform(
  x: number,
  y: number,
  angle: number,
  zoom: number,
  pivotX: number,
  pivotY: number
): [number, number] {
  if (angle === 0 && zoom === ZOOM_NONE) return [x, y];
  x -= pivotX;
  y -= pivotY;
  if (angle === 0) return [((x * zoom) >> 8) + pivotX, ((y * zoom) >> 8) + pivotY];
  let wrapped = angle;
  if (wrapped > 3600) wrapped -= 3600;
  if (wrapped < 0) wrapped += 3600;
  const [sinma, cosma] = sinCos10(wrapped);
  if (zoom === ZOOM_NONE)
    return [((cosma * x - sinma * y) >> 10) + pivotX, ((sinma * x + cosma * y) >> 10) + pivotY];
  return [
    (((cosma * x - sinma * y) * zoom) >> 18) + pivotX,
    (((sinma * x + cosma * y) * zoom) >> 18) + pivotY,
  ];
}

/** _lv_img_buf_get_transformed_area, relative to the image origin. */
function transformedArea(iw: number, ih: number, dsc: ImgDsc): Area {
  if (!isTransformed(dsc)) return box(0, 0, iw, ih);
  const corners = [
    [0, 0],
    [iw, 0],
    [0, ih],
    [iw, ih],
  ].map(([x, y]) => pointTransform(x!, y!, dsc.angle, dsc.zoom, dsc.pivotX, dsc.pivotY));
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    x1: Math.min(...xs) - 2,
    x2: Math.max(...xs) + 2,
    y1: Math.min(...ys) - 2,
    y2: Math.max(...ys) + 2,
  };
}

/** Where an image at `coords` turned by `dsc` is drawn on the panel (the clip lv_draw_img grows to). */
export function turnedImageArea(coords: Area, dsc: Partial<ImgDsc>): Area {
  const relative = transformedArea(areaWidth(coords), areaHeight(coords), {
    ...IMG_DEFAULT,
    ...dsc,
  });
  return {
    x1: relative.x1 + coords.x1,
    y1: relative.y1 + coords.y1,
    x2: relative.x2 + coords.x1,
    y2: relative.y2 + coords.y1,
  };
}

/** lv_draw_sw_transform (lv_draw_sw_transform.c) for one destination row `y` (image-relative), columns x1..x2. */
function transformRow(
  img: LvImage,
  dsc: ImgDsc,
  x1: number,
  x2: number,
  y: number,
  cbuf: Uint16Array,
  abuf: Uint8Array
): void {
  const angle = -dsc.angle;
  const zoom = div(256 * ZOOM_NONE, dsc.zoom);
  const [sinma, cosma] = sinCos10(angle);
  const transformPointUpscaled = (xin: number, yin: number): [number, number] => {
    if (angle === 0 && zoom === ZOOM_NONE) return [xin * 256, yin * 256];
    xin -= dsc.pivotX;
    yin -= dsc.pivotY;
    if (angle === 0) return [xin * zoom + dsc.pivotX * 256, yin * zoom + dsc.pivotY * 256];
    if (zoom === ZOOM_NONE)
      return [
        ((cosma * xin - sinma * yin) >> 2) + dsc.pivotX * 256,
        ((sinma * xin + cosma * yin) >> 2) + dsc.pivotY * 256,
      ];
    return [
      (((cosma * xin - sinma * yin) * zoom) >> 10) + dsc.pivotX * 256,
      (((sinma * xin + cosma * yin) * zoom) >> 10) + dsc.pivotY * 256,
    ];
  };
  const dw = x2 - x1 + 1;
  const [xs1, ys1] = transformPointUpscaled(x1, y);
  const [xs2, ys2] = transformPointUpscaled(x2, y);
  const xStep = dw > 1 ? div(256 * (xs2 - xs1), dw - 1) : 0;
  const yStep = dw > 1 ? div(256 * (ys2 - ys1), dw - 1) : 0;
  const xs0 = xs1 + 0x80;
  const ys0 = ys1 + 0x80;
  const { w: sw, h: sh, color, alpha } = img;
  const hasAlpha = img.cf !== CF_TRUE_COLOR;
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
    if (!dsc.antialias) {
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

/** lv_draw_sw_img_decoded (lv_draw_sw_img.c): draw `img` whose top-left is at `coords` (x1, y1), clipped to ctx.clip. */
function imgDecoded(ctx: Ctx, dsc: ImgDsc, coords: Area, img: LvImage): void {
  const transform = isTransformed(dsc);
  const clip = ctx.clip;
  const clipWidth = areaWidth(clip);
  if (!ctx.masks.length && !transform && img.cf === CF_TRUE_COLOR) {
    blend(ctx, { area: coords, opa: dsc.opa, src: img.color, srcArea: coords });
    return;
  }
  const cbuf = new Uint16Array(clipWidth);
  const abuf = new Uint8Array(clipWidth);
  const rowArea = { x1: clip.x1, x2: clip.x2, y1: 0, y2: 0 };
  for (let y = clip.y1; y <= clip.y2; y++) {
    const imageY = y - coords.y1;
    if (transform)
      transformRow(img, dsc, clip.x1 - coords.x1, clip.x2 - coords.x1, imageY, cbuf, abuf);
    else {
      const rowStart = imageY * img.w + (clip.x1 - coords.x1);
      cbuf.set(img.color.subarray(rowStart, rowStart + clipWidth));
      abuf.set(img.alpha.subarray(rowStart, rowStart + clipWidth));
    }
    let res: Res = CHANGED;
    if (ctx.masks.length) maskRow(ctx, abuf, 0, clip.x1, y, clipWidth);
    rowArea.y1 = rowArea.y2 = y;
    if (!transform && img.cf === CF_TRUE_COLOR && !ctx.masks.length) res = FULL;
    blend(ctx, {
      area: rowArea,
      opa: dsc.opa,
      src: cbuf,
      srcArea: rowArea,
      mask: abuf,
      maskArea: rowArea,
      maskRes: res,
    });
  }
}

/**
 * lv_draw_img + decode_and_draw (lv_draw_img.c): `coords` is the untransformed image rectangle. The clip grows to the
 * transformed area only when `angle` is truthy or there is a zoom, so a NaN angle keeps the plain clip while the draw
 * itself still transforms; one stock face relies on this.
 */
export function drawImg(
  ctx: Ctx,
  img: LvImage,
  coords: Area,
  partialDsc: Partial<ImgDsc> = {}
): void {
  const dsc = { ...IMG_DEFAULT, ...partialDsc };
  if (dsc.opa <= OPA_MIN) return;
  if (img.cf === CF_INDEXED_8BIT) {
    drawIndexedByLine(ctx, img, coords, dsc);
    return;
  }
  const drawnArea = dsc.angle || dsc.zoom !== ZOOM_NONE ? turnedImageArea(coords, dsc) : coords;
  const visible = intersect(ctx.clip, drawnArea);
  if (visible) withClip(ctx, visible, () => imgDecoded(ctx, dsc, coords, img));
}

/**
 * decode_and_draw's line-by-line path, which the firmware takes for indexed images: each row is decoded to a
 * TRUE_COLOR_ALPHA row and drawn on its own, never transformed.
 */
function drawIndexedByLine(ctx: Ctx, img: LvImage, coords: Area, dsc: ImgDsc): void {
  const visible = intersect(ctx.clip, coords);
  if (!visible) return;
  const lineWidth = areaWidth(visible);
  const row: LvImage = {
    w: lineWidth,
    h: 1,
    cf: CF_TRUE_COLOR_ALPHA,
    color: new Uint16Array(lineWidth),
    alpha: new Uint8Array(lineWidth),
  };
  const clipOri = ctx.clip;
  for (let y = visible.y1; y <= visible.y2; y++) {
    const line = { x1: visible.x1, x2: visible.x2, y1: y, y2: y };
    const lineClip = intersect(clipOri, line);
    if (!lineClip) continue;
    const rowStart = (y - coords.y1) * img.w + (visible.x1 - coords.x1);
    row.color.set(img.color.subarray(rowStart, rowStart + lineWidth));
    row.alpha.set(img.alpha.subarray(rowStart, rowStart + lineWidth));
    withClip(ctx, lineClip, () => imgDecoded(ctx, dsc, line, row));
  }
}
