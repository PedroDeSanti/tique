// @fit3/render: draw a Galaxy Fit3 watch face the way the R390 firmware does (LVGL 8.3 software renderer, RGB565).
import {
  aod,
  DataSource,
  ImageFormat,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  styles,
  WidgetType,
  type ArcWidget,
  type CompWidget,
  type Face,
  type ImageArcWidget,
  type PairWidget,
  type Raster,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { approxFont, packFont, type FontPack } from './font.ts';
import { drawArc } from './arc.ts';
import { div, newCtx, withMasks, type Area, type Ctx } from './core.ts';
import { drawImg, type LvImage } from './img.ts';
import { drawLine } from './line.ts';
import { radiusMask } from './mask-radius.ts';
import { drawRect } from './rect.ts';
import { drawLabel, type LvFont } from './text.ts';

export type { Area } from './core.ts';
export type { FontPack, PackFont } from './font.ts';

/** Live data shown by the face. `null` means "no data" (the firmware draws "--"). */
export interface Values {
  hr: number | null;
  steps: number;
  battery: number;
  kcal: number;
  /** Kilometres. */
  distance: number;
  /** °C, `null` = no weather data. */
  temperature: number | null;
  /** Minutes. */
  activeTime: number;
  floors: number;
  /** Cups. */
  water: number;
}

/** Daily targets that turn a value into a 0–100 progress (arcs, bars, rules, progress sprites). 0 = no goal = 0 %. */
export interface Goals {
  steps: number;
  kcal: number;
  activeTime: number;
  floors: number;
  water: number;
}

export interface RenderOptions {
  /** Index into styles(face); ignored when `aod` is set. Default 0. */
  style?: number;
  /** Render the always-on-display style instead. */
  aod?: boolean;
  /** "HH:MM" or "HH:MM:SS", 24 h. Default "10:08:00". */
  time?: string;
  /** "YYYY-MM-DD". Default "2023-12-28". */
  date?: string;
  values?: Partial<Values>;
  /** Default all 0, which is what a watch with no goals set (and the emulator) shows. */
  goals?: Partial<Goals>;
  /** Animation step: Animation widgets show frame `animFrame % frames`. Default 0. */
  animFrame?: number;
  /** ROM fonts (see tools/emu/extract_fonts.py). Without it text uses a block-letter stand-in. */
  fonts?: FontPack;
  /** Locale table to take dictionary strings from ("en" → font_en.bin). Default "en", else the first table. */
  locale?: string;
}

export interface RenderResult {
  width: number;
  height: number;
  /** width × height × 4, straight alpha (always opaque). Same layout as ImageData.data. */
  rgba: Uint8ClampedArray;
  /** The frame buffer as the panel gets it. */
  rgb565: Uint16Array;
  /** Why the output is not firmware-exact, if it is not (missing fonts, unsupported features). Empty = exact path. */
  approximate: string[];
  /**
   * Per widget index: the inclusive panel box it was laid out in, the same one later records align against (image
   * rectangle before rotation, label box, arc or bar box). `null` for Rule, Complication, inert types and missing images.
   */
  boxes: (Area | null)[];
}

const DEFAULT_VALUES: Values = {
  hr: 89,
  steps: 3457,
  battery: 75,
  kcal: 0,
  distance: 0,
  temperature: null,
  activeTime: 0,
  floors: 0,
  water: 0,
};

const NONE = 0xffff;
const to565 = (argb: number) =>
  (((argb >>> 19) & 31) << 11) | (((argb >>> 10) & 63) << 5) | ((argb >>> 3) & 31);

/** Source ids as plain numbers (widget records hold numbers, not DataSource members). */
const S: Readonly<Record<keyof typeof DataSource, number>> = DataSource;
const goal = (value: number, target: number) =>
  target > 0 ? Math.min(100, div(value * 100, target)) : 0;
const digits = (n: number, fmt: number) => (fmt >= 2 ? String(n).padStart(fmt, '0') : String(n));

/** Types 8, 10, 11, 12, 14, 15: the firmware builds nothing for them either. */
const inert = () => null;

const images = new WeakMap<Raster, LvImage>();

/** A raster as the LVGL image decoder hands it to the draw code. */
function lvImage(r: Raster): LvImage {
  const hit = images.get(r);
  if (hit) return hit;
  const n = r.width * r.height;
  const color = new Uint16Array(n);
  const alpha = new Uint8Array(n).fill(255);
  const d = r.data;
  let cf: LvImage['cf'] = 4;
  if (r.format === ImageFormat.Indexed8) {
    cf = 10;
    for (let i = 0; i < n; i++) {
      const p = d[1024 + i]! * 4; // B, G, R, A; lv_color_make truncates
      color[i] = ((d[p + 2]! >> 3) << 11) | ((d[p + 1]! >> 2) << 5) | (d[p]! >> 3);
      alpha[i] = d[p + 3]!;
    }
  } else {
    const stride = r.format === ImageFormat.RGB565A ? 3 : 2;
    if (stride === 3) cf = 5;
    for (let i = 0; i < n; i++) {
      color[i] = d[i * stride]! | (d[i * stride + 1]! << 8);
      if (stride === 3) alpha[i] = d[i * 3 + 2]!;
    }
  }
  const img = { w: r.width, h: r.height, cf, color, alpha };
  images.set(r, img);
  return img;
}

interface Clock {
  h: number;
  m: number;
  s: number;
  year: number;
  month: number;
  day: number;
  /** 0 = Monday. */
  weekday: number;
}

function clock(time: string, date: string): Clock {
  const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
  const [year = 2023, month = 1, day = 1] = date.split('-').map(Number);
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return { h, m, s, year, month, day, weekday };
}

/** Draws one face style into a fresh 256 × 402 RGB565 frame and returns it as RGBA too. */
export function render(face: Face, opts: RenderOptions = {}): RenderResult {
  const style: StyleEntry | undefined = opts.aod ? aod(face) : styles(face)[opts.style ?? 0];
  if (!style)
    throw new Error(opts.aod ? 'face has no AOD style' : `face has no style ${opts.style ?? 0}`);
  const v = { ...DEFAULT_VALUES, ...opts.values };
  const goals = { steps: 0, kcal: 0, activeTime: 0, floors: 0, water: 0, ...opts.goals };
  const t = clock(opts.time ?? '10:08:00', opts.date ?? '2023-12-28');
  const approximate: string[] = [];
  const ctx = newCtx(PANEL_WIDTH, PANEL_HEIGHT);
  const tables = face.entries.flatMap((e) => (e.kind === 'localeTable' ? [e] : []));
  const items =
    (tables.find((e) => e.path.endsWith(`font_${opts.locale ?? 'en'}.bin`)) ?? tables[0])?.items ??
    [];
  const bindings = face.entries.flatMap((e) => (e.kind === 'fontBinding' ? [e] : []));

  /** 0–100 progress of the sources that have one; progress sprites pick their frame from it. */
  const PROGRESS: Record<number, number> = {
    [S.Battery]: Math.max(0, Math.min(100, v.battery)),
    [S.HeartRate]: v.hr ? Math.min(100, div(v.hr * 100, 220)) : 0,
    [S.Steps]: goal(v.steps, goals.steps),
    [S.Calories]: goal(v.kcal, goals.kcal),
    [S.ActiveTime]: goal(v.activeTime, goals.activeTime),
    [S.Floors]: goal(v.floors, goals.floors),
    [S.WaterIntake]: goal(v.water, goals.water),
  };
  /** 0–100 progress of a source, as arcs, bars, rules and hands use it. */
  const progress = (src: number): number => (src === S.Zero ? 100 : (PROGRESS[src] ?? 0));
  const hour = t.h;
  /** The number each source shows; `null` = no data. */
  const VALUES: Record<number, number | null> = {
    [S.Hour]: hour,
    [S.HourTens]: div(hour, 10),
    [S.HourUnits]: hour % 10,
    [S.AmPm]: hour >= 12 ? 1 : 0,
    [S.Minute]: t.m,
    [S.MinuteTens]: div(t.m, 10),
    [S.MinuteUnits]: t.m % 10,
    [S.Second]: t.s,
    [S.SecondTens]: div(t.s, 10),
    [S.SecondUnits]: t.s % 10,
    [S.Weekday]: t.weekday,
    [S.Day]: t.day,
    [S.DayTens]: div(t.day, 10),
    [S.DayUnits]: t.day % 10,
    [S.Month]: t.month,
    [S.MonthTens]: div(t.month, 10),
    [S.MonthUnits]: t.month % 10,
    [S.Year]: t.year,
    [S.YearThousands]: div(t.year, 1000) % 10,
    [S.YearHundreds]: div(t.year, 100) % 10,
    [S.YearTens]: div(t.year, 10) % 10,
    [S.YearUnits]: t.year % 10,
    [S.Steps]: v.steps,
    [S.Battery]: v.battery,
    [S.HeartRate]: v.hr || null,
    [S.Calories]: v.kcal,
    [S.Distance]: v.distance,
    [S.WeatherTemperature]: v.temperature,
    [S.ActiveTime]: v.activeTime,
    [S.Floors]: v.floors,
    [S.WaterIntake]: v.water,
  };
  const value = (src: number): number | null => (src in VALUES ? VALUES[src]! : 0);
  /** Dictionary index of a source (Month is zero-based there). */
  const dictIndex = (src: number) => (src === S.Month ? t.month - 1 : (value(src) ?? 0));

  const boxes: (Area | null)[] = [];
  const panel: Area = { x1: 0, y1: 0, x2: PANEL_WIDTH - 1, y2: PANEL_HEIGHT - 1 };
  /** Top-left of a box placed by alignCode against the alignTarget record (2 = top-mid, 3 = top-right). */
  const place = (
    code: number,
    target: number,
    x: number,
    y: number,
    bw: number
  ): [number, number] => {
    const b = boxes[target] ?? panel;
    const tw = b.x2 - b.x1 + 1;
    if (code === 3) return [b.x1 + tw - bw + x, b.y1 + y];
    if (code === 2) return [b.x1 + div(tw, 2) - div(bw, 2) + x, b.y1 + y];
    return [x, y];
  };
  const image = (r: Raster | undefined, x: number, y: number, dsc = {}): Area | null => {
    if (!r) return null;
    const coords = { x1: x, y1: y, x2: x + r.width - 1, y2: y + r.height - 1 };
    drawImg(ctx, lvImage(r), coords, dsc);
    return coords;
  };
  /** Arc and ImageArc: the background span [bgStart, bgEnd] rotated by `rot`, filled up to the source's progress. */
  const arc = (
    wd: ArcWidget | ImageArcWidget,
    rot: number,
    bgStart: number,
    bgEnd: number,
    fill: { color: number } | { img: LvImage }
  ): Area => {
    const r = div(Math.min(wd.width, wd.height), 2);
    const p = progress(wd.source);
    const end = p >= 100 ? bgEnd : p <= 0 ? bgStart : div(p * (bgEnd - bgStart), 100) + bgStart;
    drawArc(
      ctx,
      { width: Math.min(wd.thickness, r), rounded: !!wd.rounded, ...fill },
      wd.x + r,
      wd.y + r,
      r,
      bgStart + rot,
      end + rot
    );
    return { x1: wd.x, y1: wd.y, x2: wd.x + wd.width - 1, y2: wd.y + wd.height - 1 };
  };

  const fontFor = (n: number, what: string): LvFont => {
    const b = bindings.find((e) => e.path.endsWith(`font_${n}.bin`));
    const size = b?.pixelSize ?? 24;
    if (b && opts.fonts) {
      const i = opts.fonts.map[`${b.selector}/${size}`];
      if (i !== undefined && i >= 0) return packFont(opts.fonts, i);
      approximate.push(
        `${what}: font_${n} (selector ${b.selector}, ${size} px) is not in the font pack`
      );
    } else approximate.push(`${what}: no font pack`);
    return approxFont(size);
  };

  const label = (wd: PairWidget | CompWidget, i: number, text: string): Area => {
    const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, wd.width);
    const box = { x1: x, y1: y, x2: x + wd.width - 1, y2: y + wd.height - 1 };
    const align = wd.alignCode === 1 ? 1 : wd.alignCode === 3 ? 3 : 2;
    const letterSpace = wd.type === WidgetType.Comp ? wd.letterSpacing : 0;
    drawLabel(
      ctx,
      { font: fontFor(wd.font, `widget ${i}`), color: to565(wd.color), letterSpace, align },
      box,
      text
    );
    return box;
  };

  type Draw<K extends WidgetType> = (wd: Extract<Widget, { type: K }>, i: number) => Area | null;
  const DRAW: { [K in WidgetType]: Draw<K> } = {
    [WidgetType.Static]: (wd) => {
      const r = style.images[wd.image];
      const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, r?.width ?? 0);
      return image(r, x, y);
    },
    [WidgetType.Hand]: (wd) => {
      const r = style.images[wd.image];
      const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, r?.width ?? 0);
      const [num, den] =
        wd.source === S.Hour
          ? [(t.h % 12) * 60 + t.m, 720]
          : wd.source === S.Minute
            ? [t.m, 60]
            : wd.source === S.Second
              ? [t.s, 60]
              : wd.source === S.Weekday
                ? [(t.weekday + 1) % 7, 7] // Sunday = 0 here, unlike the dictionaries
                : wd.source === S.Month
                  ? [t.month, 12]
                  : [progress(wd.source), 100];
      let angle = wd.startAngle * 10 + div((wd.endAngle - wd.startAngle) * 10 * num, den);
      angle = ((angle % 3600) + 3600) % 3600;
      return image(r, x, y, { angle, pivotX: wd.pivotX, pivotY: wd.pivotY });
    },
    [WidgetType.Sprite]: (wd) => {
      const n = wd.frames.length;
      const k =
        wd.source in PROGRESS ? div(progress(wd.source) * (n - 1), 100) : dictIndex(wd.source);
      return image(style.images[wd.frames[Math.max(0, Math.min(n - 1, k))]!], wd.x, wd.y);
    },
    [WidgetType.Animation]: (wd) =>
      wd.frames.length
        ? image(style.images[wd.frames[(opts.animFrame ?? 0) % wd.frames.length]!], wd.x, wd.y)
        : null,
    [WidgetType.Pair]: (wd, i) => {
      const n = value(wd.source);
      let text: string;
      if (wd.dictionaryBase !== NONE) text = items[wd.dictionaryBase + dictIndex(wd.source)] ?? '';
      else if (wd.source === S.AmPm) text = t.h >= 12 ? 'p.m.' : 'a.m.';
      else text = n === null ? '--' : digits(n, wd.numberFormat);
      return label(wd, i, text);
    },
    [WidgetType.Comp]: (wd, i) => {
      if (wd.rotation) approximate.push(`widget ${i}: rotated text is drawn unrotated`);
      const order = wd.order && wd.order !== NONE ? (items[wd.order] ?? '1234') : '1234';
      let text = '';
      for (const c of order) {
        const p = wd.parts[Number(c) - 1];
        if (!p || p.base === NONE) continue;
        let mid = '';
        if (p.source !== NONE) {
          if (p.numeric) {
            const n = value(p.source);
            const glyphs = items[p.base] ?? '';
            mid =
              n === null
                ? '--'
                : digits(n, p.numberFormat).replace(/\d/g, (d) =>
                    glyphs.length >= 10 ? glyphs[Number(d)]! : d
                  );
          } else mid = items[p.base + dictIndex(p.source)] ?? '';
        }
        text +=
          (p.prefix !== NONE ? (items[p.prefix] ?? '') : '') +
          mid +
          (p.suffix !== NONE ? (items[p.suffix] ?? '') : '');
      }
      return label(wd, i, text);
    },
    [WidgetType.Arc]: (wd) =>
      arc(wd, wd.startAngle, 0, (((wd.endAngle - wd.startAngle) % 360) + 360) % 360 || 360, {
        color: to565(wd.color),
      }),
    [WidgetType.ImageArc]: (wd) => {
      const img = style.images[wd.image];
      return arc(
        wd,
        wd.orientation,
        wd.startAngle,
        wd.endAngle,
        img ? { img: lvImage(img) } : { color: to565(0) }
      );
    },
    [WidgetType.Rule]: (wd) => {
      const p = progress(wd.source);
      const x2 = wd.x1 + div((wd.x2 - wd.x1) * p, 100);
      const y2 = wd.y1 + div((wd.y2 - wd.y1) * p, 100);
      const round = !!wd.rounded;
      drawLine(
        ctx,
        { width: wd.thickness, color: to565(wd.color), roundStart: round, roundEnd: round },
        wd.x1,
        wd.y1,
        x2,
        y2
      );
      return null;
    },
    [WidgetType.LineBar]: (wd) => {
      const bar = { x1: wd.x, y1: wd.y, x2: wd.x + wd.width - 1, y2: wd.y + wd.height - 1 };
      const r = style.images[wd.image];
      const range = wd.max - wd.min;
      if (!r || range <= 0) return bar;
      const cur = Math.max(wd.min, Math.min(wd.max, progress(wd.source)));
      const hor = wd.width >= wd.height;
      const len = div((hor ? wd.width : wd.height) * (cur - wd.min), range);
      const indic = hor ? { ...bar, x2: bar.x1 + len } : { ...bar, y1: bar.y2 - len + 1 };
      if ((hor ? indic.x2 - indic.x1 : indic.y2 - indic.y1) + 1 <= 1) return bar;
      const radius = wd.rounded ? wd.thickness >> 1 : 0;
      withMasks(ctx, [radiusMask(bar, 0, false), radiusMask(indic, radius, false)], () =>
        drawRect(ctx, { radius, bgImg: lvImage(r), bgImgTiled: true }, bar)
      );
      return bar;
    },
    [WidgetType.Complication]: (_, i) => {
      approximate.push(`widget ${i}: type ${WidgetType.Complication} is not drawn`);
      return null;
    },
    [WidgetType.Inert8]: inert,
    [WidgetType.Inert10]: inert,
    [WidgetType.Inert11]: inert,
    [WidgetType.Inert12]: inert,
    [WidgetType.Inert14]: inert,
    [WidgetType.Inert15]: inert,
  };

  style.widgets.forEach((wd, i) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DRAW[wd.type] takes wd; TS cannot correlate the unions
    const draw = DRAW[wd.type] as ((w: Widget, i: number) => Area | null) | undefined;
    if (draw) boxes[i] = draw(wd, i);
    else {
      boxes[i] = null;
      approximate.push(`widget ${i}: type ${wd.type} is not drawn`);
    }
  });
  return {
    width: PANEL_WIDTH,
    height: PANEL_HEIGHT,
    rgba: toRgba(ctx),
    rgb565: ctx.buf,
    approximate,
    boxes,
  };
}

function toRgba(ctx: Ctx): Uint8ClampedArray {
  const out = new Uint8ClampedArray(ctx.buf.length * 4);
  ctx.buf.forEach((c, i) => {
    out[i * 4] = (((c >> 11) & 31) * 255 + 15) / 31;
    out[i * 4 + 1] = (((c >> 5) & 63) * 255 + 31) / 63;
    out[i * 4 + 2] = ((c & 31) * 255 + 15) / 31;
    out[i * 4 + 3] = 255;
  });
  return out;
}
