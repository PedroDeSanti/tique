// Images: lv_draw_img.c, lv_draw_sw_img.c, lv_draw_sw_transform.c.
import {
  CHANGED,
  FULL,
  OPA_MIN,
  TRANSP,
  applyMasks,
  blend,
  div,
  h,
  intersect,
  mix,
  sin,
  w,
  withClip,
  type Area,
  type Ctx,
  type Res,
} from './core.ts';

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
function transformedArea(iw: number, ih: number, d: ImgDsc): Area {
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
