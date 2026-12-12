/**
 * @fit3/render: draw a Galaxy Fit3 watch face the way the R390 firmware does (LVGL 8.3 software renderer, RGB565).
 *
 * @module
 */
import {
  aod,
  DataSource,
  ImageFormat,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  styles,
  WidgetType,
  type AnimationWidget,
  type ArcWidget,
  type CompWidget,
  type HandWidget,
  type Face,
  type ImageArcWidget,
  type PairWidget,
  type Raster,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { approxFont, packFont, type FontPack } from './font.ts';
import { drawArc } from './arc.ts';
import { areaWidth, box, div, newCtx, withMasks, type Area, type Ctx } from './core.ts';
import {
  CF_INDEXED_8BIT,
  CF_TRUE_COLOR,
  CF_TRUE_COLOR_ALPHA,
  drawImg,
  turnedImageArea,
  type ImgDsc,
  type LvImage,
} from './img.ts';
import { drawLine, lineBox } from './line.ts';
import { radiusMask } from './mask-radius.ts';
import { drawRect } from './rect.ts';
import { drawLabel, drawTurnedLabel, type LvFont } from './text.ts';

export type { Area } from './core.ts';
export { mix } from './core.ts';
export type { LvImage } from './img.ts';
export { asFontPack } from './font.ts';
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
  /** Playback time: each Animation widget steps by its own `periodMs`. Overrides `animFrame`. */
  elapsedMs?: number;
  /**
   * Whether AM/PM shows. A watch on the 24-hour clock hides every AM/PM widget (the default, as on
   * the band); the emulator, whose settings store is all zeros, draws them.
   */
  amPm?: boolean;
  /** ROM fonts (see tools/emu/extract_fonts.py). Without it text uses a block-letter stand-in. */
  fonts?: FontPack;
  /** Locale table to take dictionary strings from ("en" → font_en.bin). Default "en", else the first table. */
  locale?: string;
  /**
   * Which widgets reach the frame, by index; default all. A hidden widget is still laid out, so its box and the
   * boxes aligned against it stay where they are, but its pixels are dropped.
   */
  visible?: (index: number) => boolean;
}

export interface RenderResult {
  width: number;
  height: number;
  /** width × height × 4, straight alpha (always opaque). Same layout as ImageData.data. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** The frame buffer as the panel gets it. */
  rgb565: Uint16Array;
  /** Why the output is not firmware-exact, if it is not (missing fonts, unsupported features). Empty = exact path. */
  approximate: string[];
  /**
   * Per widget index: the inclusive panel box it was laid out in, the same one later records align against (image
   * rectangle before rotation, label box, arc or bar box, a Rule's whole line). `null` for Complication, inert types and missing images.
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
const Source: Readonly<Record<keyof typeof DataSource, number>> = DataSource;
const goal = (value: number, target: number) =>
  target > 0 ? Math.min(100, div(value * 100, target)) : 0;
const digits = (n: number, fmt: number) => (fmt >= 2 ? String(n).padStart(fmt, '0') : String(n));

/** Types 8, 10, 11, 12, 14, 15: the firmware builds nothing for them either. */
const inert = () => null;

/** A Comp's rotation as lv_img_set_angle keeps it: read as int16, then brought into 0..3599 tenths of a degree. */
function turnAngle(rotation: number): number {
  const angle = ((rotation << 16) >> 16) % 3600;
  return angle < 0 ? angle + 3600 : angle;
}

const [LEFT_TEXT, CENTRE_TEXT, RIGHT_TEXT] = [1, 2, 3];

/**
 * The text align a turned Comp draws its canvas text with, by alignCode (0x2c107cfa): the lv_align_t codes 1–21 pick
 * left, centre or right by the side they name; 0xFFFF is left; anything else is centred.
 */
const TURNED_TEXT_ALIGN = [
  CENTRE_TEXT,
  LEFT_TEXT,
  CENTRE_TEXT,
  RIGHT_TEXT,
  LEFT_TEXT,
  CENTRE_TEXT,
  RIGHT_TEXT,
  LEFT_TEXT,
  RIGHT_TEXT,
  CENTRE_TEXT,
  LEFT_TEXT,
  CENTRE_TEXT,
  RIGHT_TEXT,
  LEFT_TEXT,
  CENTRE_TEXT,
  RIGHT_TEXT,
  LEFT_TEXT,
  LEFT_TEXT,
  LEFT_TEXT,
  RIGHT_TEXT,
  RIGHT_TEXT,
  RIGHT_TEXT,
];

const turnedTextAlign = (alignCode: number) =>
  alignCode === NONE ? LEFT_TEXT : (TURNED_TEXT_ALIGN[alignCode] ?? CENTRE_TEXT);

const images = new WeakMap<Raster, LvImage>();

/** Size of an Indexed8 palette: 256 entries of 4 bytes, ahead of the pixel indices. */
const PALETTE_BYTES = 1024;

/** RGB565 of a palette entry stored as B, G, R, A bytes; lv_color_make truncates each channel. */
const paletteColor = (data: Uint8Array, entry: number) =>
  ((data[entry + 2]! >> 3) << 11) | ((data[entry + 1]! >> 2) << 5) | (data[entry]! >> 3);

/** A raster as the LVGL image decoder hands it to the draw code. */
export function lvImage(raster: Raster): LvImage {
  const hit = images.get(raster);
  if (hit) return hit;
  const pixels = raster.width * raster.height;
  const color = new Uint16Array(pixels);
  const alpha = new Uint8Array(pixels).fill(255);
  const data = raster.data;
  let cf: LvImage['cf'] = CF_TRUE_COLOR;
  if (raster.format === ImageFormat.Indexed8) {
    cf = CF_INDEXED_8BIT;
    for (let i = 0; i < pixels; i++) {
      const entry = data[PALETTE_BYTES + i]! * 4;
      color[i] = paletteColor(data, entry);
      alpha[i] = data[entry + 3]!;
    }
  } else {
    const stride = raster.format === ImageFormat.RGB565A ? 3 : 2;
    if (stride === 3) cf = CF_TRUE_COLOR_ALPHA;
    for (let i = 0; i < pixels; i++) {
      color[i] = data[i * stride]! | (data[i * stride + 1]! << 8);
      if (stride === 3) alpha[i] = data[i * 3 + 2]!;
    }
  }
  const img = { w: raster.width, h: raster.height, cf, color, alpha };
  images.set(raster, img);
  return img;
}

interface Clock {
  h: number;
  m: number;
  s: number;
  year: number;
  month: number;
  day: number;
  /** 0 = Monday, as the dictionaries order the days. */
  weekday: number;
}

const CLOCK_HANDS = new Set([Source.Hour, Source.Minute, Source.Second]);

/**
 * The degrees a Hand sweeps over its source's range. A clock hand always goes a whole turn, clockwise
 * when its end angle is past its start and back otherwise, so one whose two angles match still moves.
 */
function handSweep({ source, startAngle, endAngle }: HandWidget): number {
  if (!CLOCK_HANDS.has(source)) return endAngle - startAngle;
  return endAngle > startAngle ? 360 : -360;
}

/** Days since Sunday, the weekday a Hand widget turns with. */
const daysSinceSunday = (date: Clock) => (date.weekday + 1) % 7;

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
  const values = { ...DEFAULT_VALUES, ...opts.values };
  const goals = { steps: 0, kcal: 0, activeTime: 0, floors: 0, water: 0, ...opts.goals };
  const now = clock(opts.time ?? '10:08:00', opts.date ?? '2023-12-28');
  const showsAmPm = opts.amPm === true;
  const approximate: string[] = [];
  const ctx = newCtx(PANEL_WIDTH, PANEL_HEIGHT);
  const tables = face.entries.flatMap((e) => (e.kind === 'localeTable' ? [e] : []));
  const items =
    (tables.find((e) => e.path.endsWith(`font_${opts.locale ?? 'en'}.bin`)) ?? tables[0])?.items ??
    [];
  const bindings = face.entries.flatMap((e) => (e.kind === 'fontBinding' ? [e] : []));

  /** 0–100 progress of the sources that have one; progress sprites pick their frame from it. */
  const PROGRESS: Record<number, number> = {
    [Source.Battery]: Math.max(0, Math.min(100, values.battery)),
    [Source.HeartRate]: values.hr ? Math.min(100, div(values.hr * 100, 220)) : 0,
    [Source.Steps]: goal(values.steps, goals.steps),
    [Source.Calories]: goal(values.kcal, goals.kcal),
    [Source.ActiveTime]: goal(values.activeTime, goals.activeTime),
    [Source.Floors]: goal(values.floors, goals.floors),
    [Source.WaterIntake]: goal(values.water, goals.water),
  };
  /** 0–100 progress of a source, as arcs, bars, rules and hands use it. */
  const progress = (src: number): number => (src === Source.Zero ? 100 : (PROGRESS[src] ?? 0));
  const hour = now.h;
  /** The number each source shows; `null` = no data. */
  const VALUES: Record<number, number | null> = {
    [Source.Hour]: hour,
    [Source.HourTens]: div(hour, 10),
    [Source.HourUnits]: hour % 10,
    [Source.AmPm]: hour >= 12 ? 1 : 0,
    [Source.Minute]: now.m,
    [Source.MinuteTens]: div(now.m, 10),
    [Source.MinuteUnits]: now.m % 10,
    [Source.Second]: now.s,
    [Source.SecondTens]: div(now.s, 10),
    [Source.SecondUnits]: now.s % 10,
    [Source.Weekday]: now.weekday,
    [Source.Day]: now.day,
    [Source.DayTens]: div(now.day, 10),
    [Source.DayUnits]: now.day % 10,
    [Source.Month]: now.month,
    [Source.MonthTens]: div(now.month, 10),
    [Source.MonthUnits]: now.month % 10,
    [Source.Year]: now.year,
    [Source.YearThousands]: div(now.year, 1000) % 10,
    [Source.YearHundreds]: div(now.year, 100) % 10,
    [Source.YearTens]: div(now.year, 10) % 10,
    [Source.YearUnits]: now.year % 10,
    [Source.Steps]: values.steps,
    [Source.Battery]: values.battery,
    [Source.HeartRate]: values.hr || null,
    [Source.Calories]: values.kcal,
    [Source.Distance]: values.distance,
    [Source.WeatherTemperature]: values.temperature,
    [Source.ActiveTime]: values.activeTime,
    [Source.Floors]: values.floors,
    [Source.WaterIntake]: values.water,
  };
  const value = (src: number): number | null => (src in VALUES ? VALUES[src]! : 0);
  /** Dictionary index of a source (Month is zero-based there). */
  const dictIndex = (src: number) => (src === Source.Month ? now.month - 1 : (value(src) ?? 0));

  const boxes: (Area | null)[] = [];
  const panel = box(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  /** The box a record aligns against: a Rule's line is drawn but gives nothing to align to. */
  const anchorBox = (target: number) =>
    style.widgets[target]?.type === WidgetType.Rule ? null : boxes[target];
  /** Top-left of a box placed by alignCode against the alignTarget record (2 = top-mid, 3 = top-right). */
  const place = (
    code: number,
    target: number,
    x: number,
    y: number,
    width: number
  ): [number, number] => {
    const anchor = anchorBox(target) ?? panel;
    const anchorWidth = areaWidth(anchor);
    if (code === 3) return [anchor.x1 + anchorWidth - width + x, anchor.y1 + y];
    if (code === 2) return [anchor.x1 + div(anchorWidth, 2) - div(width, 2) + x, anchor.y1 + y];
    return [x, y];
  };
  const image = (
    raster: Raster | undefined,
    x: number,
    y: number,
    dsc: Partial<ImgDsc> = {}
  ): Area | null => {
    if (!raster) return null;
    const coords = box(x, y, raster.width, raster.height);
    drawImg(ctx, lvImage(raster), coords, dsc);
    return dsc.angle ? turnedImageArea(coords, dsc) : coords;
  };
  /** Arc and ImageArc: the background span [bgStart, bgEnd] rotated by `rot`, filled up to the source's progress. */
  const arc = (
    wd: ArcWidget | ImageArcWidget,
    rot: number,
    bgStart: number,
    bgEnd: number,
    fill: { color: number } | { img: LvImage }
  ): Area => {
    const radius = div(Math.min(wd.width, wd.height), 2);
    const percent = progress(wd.source);
    const end =
      percent >= 100
        ? bgEnd
        : percent <= 0
          ? bgStart
          : div(percent * (bgEnd - bgStart), 100) + bgStart;
    drawArc(
      ctx,
      { width: Math.min(wd.thickness, radius), rounded: !!wd.rounded, ...fill },
      wd.x + radius,
      wd.y + radius,
      radius,
      bgStart + rot,
      end + rot
    );
    return box(wd.x, wd.y, wd.width, wd.height);
  };

  const fontFor = (n: number, what: string): LvFont => {
    const binding = bindings.find((e) => e.path.endsWith(`font_${n}.bin`));
    const size = binding?.pixelSize ?? 24;
    if (binding && opts.fonts) {
      const font = `font_${n} (selector ${binding.selector}, ${size} px)`;
      const index = opts.fonts.map[`${binding.selector}/${size}`];
      if (index !== undefined && index >= 0) {
        if (opts.fonts.fonts[index]?.reconstructed)
          approximate.push(`${what}: ${font} is rebuilt from Roboto, not read from the watch`);
        return packFont(opts.fonts, index);
      }
      approximate.push(`${what}: ${font} is not in the font pack`);
    } else approximate.push(`${what}: no font pack`);
    return approxFont(size);
  };

  const label = (wd: PairWidget | CompWidget, i: number, text: string): Area | null => {
    const font = fontFor(wd.font, `widget ${i}`);
    const color = to565(wd.color);
    const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, wd.width);
    const area = box(x, y, wd.width, wd.height);
    if (wd.type === WidgetType.Comp && wd.rotation) {
      const align = turnedTextAlign(wd.alignCode);
      const dsc = { font, color, letterSpace: wd.letterSpacing, align };
      return drawTurnedLabel(ctx, dsc, area, text, turnAngle(wd.rotation));
    }
    const align =
      wd.alignCode === LEFT_TEXT
        ? LEFT_TEXT
        : wd.alignCode === RIGHT_TEXT
          ? RIGHT_TEXT
          : CENTRE_TEXT;
    const letterSpace = wd.type === WidgetType.Comp ? wd.letterSpacing : 0;
    drawLabel(ctx, { font, color, letterSpace, align }, area, text);
    return area;
  };

  type Draw<K extends WidgetType> = (wd: Extract<Widget, { type: K }>, i: number) => Area | null;
  const DRAW: { [K in WidgetType]: Draw<K> } = {
    [WidgetType.Static]: (wd) => {
      const raster = style.images[wd.image];
      const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, raster?.width ?? 0);
      return image(raster, x, y);
    },
    [WidgetType.Hand]: (wd) => {
      const raster = style.images[wd.image];
      const [x, y] = place(wd.alignCode, wd.alignTarget, wd.x, wd.y, raster?.width ?? 0);
      const [num, den] =
        wd.source === Source.Hour
          ? [(now.h % 12) * 60 + now.m, 720]
          : wd.source === Source.Minute
            ? [now.m, 60]
            : wd.source === Source.Second
              ? [now.s, 60]
              : wd.source === Source.Weekday
                ? [daysSinceSunday(now), 7]
                : wd.source === Source.Month
                  ? [now.month, 12]
                  : [progress(wd.source), 100];
      let angle = wd.startAngle * 10 + div(handSweep(wd) * 10 * num, den);
      angle = ((angle % 3600) + 3600) % 3600;
      return image(raster, x, y, { angle, pivotX: wd.pivotX, pivotY: wd.pivotY });
    },
    [WidgetType.Sprite]: (wd) => {
      const last = wd.frames.length - 1;
      const frame =
        wd.source in PROGRESS ? div(progress(wd.source) * last, 100) : dictIndex(wd.source);
      return image(style.images[wd.frames[Math.max(0, Math.min(last, frame))]!], wd.x, wd.y);
    },
    [WidgetType.Animation]: (wd) =>
      wd.frames.length
        ? image(style.images[wd.frames[animationFrame(wd, opts)]!], wd.x, wd.y)
        : null,
    [WidgetType.Pair]: (wd, i) => {
      const number = value(wd.source);
      let text: string;
      if (wd.dictionaryBase !== NONE) text = items[wd.dictionaryBase + dictIndex(wd.source)] ?? '';
      else if (wd.source === Source.AmPm) text = now.h >= 12 ? 'p.m.' : 'a.m.';
      else text = number === null ? '--' : digits(number, wd.numberFormat);
      return label(wd, i, text);
    },
    [WidgetType.Comp]: (wd, i) => {
      const order = wd.order && wd.order !== NONE ? (items[wd.order] ?? '1234') : '1234';
      let text = '';
      for (const partNumber of order) {
        const part = wd.parts[Number(partNumber) - 1];
        if (!part || part.base === NONE || (!showsAmPm && part.source === Source.AmPm)) continue;
        let mid = '';
        if (part.source !== NONE) {
          if (part.numeric) {
            const number = value(part.source);
            const glyphs = items[part.base] ?? '';
            mid =
              number === null
                ? '--'
                : digits(number, part.numberFormat).replace(/\d/g, (digit) =>
                    glyphs.length >= 10 ? glyphs[Number(digit)]! : digit
                  );
          } else mid = items[part.base + dictIndex(part.source)] ?? '';
        }
        text +=
          (part.prefix !== NONE ? (items[part.prefix] ?? '') : '') +
          mid +
          (part.suffix !== NONE ? (items[part.suffix] ?? '') : '');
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
      const percent = progress(wd.source);
      const x2 = wd.x1 + div((wd.x2 - wd.x1) * percent, 100);
      const y2 = wd.y1 + div((wd.y2 - wd.y1) * percent, 100);
      const round = !!wd.rounded;
      const dsc = {
        width: wd.thickness,
        color: to565(wd.color),
        roundStart: round,
        roundEnd: round,
      };
      drawLine(ctx, dsc, wd.x1, wd.y1, x2, y2);
      return lineBox(dsc, wd.x1, wd.y1, wd.x2, wd.y2);
    },
    [WidgetType.LineBar]: (wd) => {
      const bar = box(wd.x, wd.y, wd.width, wd.height);
      const raster = style.images[wd.image];
      const range = wd.max - wd.min;
      if (!raster || range <= 0) return bar;
      const cur = Math.max(wd.min, Math.min(wd.max, progress(wd.source)));
      const hor = wd.width >= wd.height;
      const len = div((hor ? wd.width : wd.height) * (cur - wd.min), range);
      const indic = hor ? { ...bar, x2: bar.x1 + len } : { ...bar, y1: bar.y2 - len + 1 };
      if ((hor ? indic.x2 - indic.x1 : indic.y2 - indic.y1) + 1 <= 1) return bar;
      const radius = wd.rounded ? wd.thickness >> 1 : 0;
      withMasks(ctx, [radiusMask(bar, 0, false), radiusMask(indic, radius, false)], () =>
        drawRect(ctx, { radius, bgImg: lvImage(raster), bgImgTiled: true }, bar)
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

  const frame = ctx.buf;
  let offscreen: Uint16Array | undefined;
  const drawOffscreen = (draw: () => Area | null) => {
    ctx.buf = offscreen ??= new Uint16Array(frame.length);
    try {
      return draw();
    } finally {
      ctx.buf = frame;
    }
  };
  style.widgets.forEach((wd, i) => {
    if (!showsAmPm && wd.source === Source.AmPm) {
      boxes[i] = null;
      return;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- DRAW[wd.type] takes wd; TS cannot correlate the unions
    const draw = DRAW[wd.type] as ((w: Widget, i: number) => Area | null) | undefined;
    if (draw)
      boxes[i] = opts.visible?.(i) === false ? drawOffscreen(() => draw(wd, i)) : draw(wd, i);
    else {
      boxes[i] = null;
      approximate.push(`widget ${i}: type ${wd.type} is not drawn`);
    }
  });
  return {
    width: PANEL_WIDTH,
    height: PANEL_HEIGHT,
    rgba: toRgba(ctx),
    rgb565: frame,
    approximate,
    boxes,
  };
}

/**
 * The frame Animation `wd` shows: `elapsedMs` in its own periods when given, else `animFrame`. An
 * animation without a period holds its first frame.
 */
export function animationFrame(
  wd: AnimationWidget,
  opts: Pick<RenderOptions, 'animFrame' | 'elapsedMs'>
): number {
  if (opts.elapsedMs === undefined) return (opts.animFrame ?? 0) % wd.frames.length;
  if (wd.periodMs <= 0) return 0;
  return Math.floor(opts.elapsedMs / wd.periodMs) % wd.frames.length;
}

function toRgba(ctx: Ctx): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(ctx.buf.length * 4);
  ctx.buf.forEach((c, i) => {
    out[i * 4] = (((c >> 11) & 31) * 255 + 15) / 31;
    out[i * 4 + 1] = (((c >> 5) & 63) * 255 + 31) / 63;
    out[i * 4 + 2] = ((c & 31) * 255 + 15) / 31;
    out[i * 4 + 3] = 255;
  });
  return out;
}
