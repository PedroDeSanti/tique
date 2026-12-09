// Editing helpers. The usual custom face: take a stock skeleton, swap its images, renumber it.
import { entryName } from './container.ts';
import { FormatError } from './errors.ts';
import { encodeRaster, type RgbaImage } from './image.ts';
import {
  ImageFormat,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  WidgetType,
  type AnimationWidget,
  type Entry,
  type Face,
  type FontBindingEntry,
  type PairWidget,
  type PreviewEntry,
  type Raster,
  type SettingEntry,
  type StyleEntry,
  type Widget,
} from './model.ts';
import { widgetImages } from './widgets.ts';

/** Selectable styles in container order (style0..N). */
export const styles = (face: Face): StyleEntry[] =>
  face.entries.filter(
    (e): e is StyleEntry => e.kind === 'style' && entryName(e.path) !== 'aod.bin'
  );

/** The always-on-display style. */
export const aod = (face: Face): StyleEntry | undefined =>
  face.entries.find((e): e is StyleEntry => e.kind === 'style' && entryName(e.path) === 'aod.bin');

export const setting = (face: Face): SettingEntry | undefined =>
  face.entries.find((e): e is SettingEntry => e.kind === 'setting');

/** The picker thumbnails (preview.bin), one frame per style. */
export const preview = (face: Face): PreviewEntry | undefined =>
  face.entries.find((e): e is PreviewEntry => e.kind === 'preview');

/** Font bindings by N of their font_N.bin, the index a Pair's `font` names (§4.2). */
export const fontBindings = (face: Face): Map<number, FontBindingEntry> =>
  new Map(
    face.entries
      .filter((e): e is FontBindingEntry => e.kind === 'fontBinding')
      .map((e) => [Number(/font_(\d+)\.bin$/.exec(entryName(e.path))?.[1]), e])
  );

/**
 * Replace image `index` of a style with new pixels of any size. Keeps the old format unless
 * `format` is given. Widgets point at images by index, so serialize() recomputes every
 * offset and size. Hand pivots are scaled with the image so the rotation centre stays put
 * relative to the artwork.
 */
export function replaceImage(
  style: StyleEntry,
  index: number,
  image: RgbaImage,
  format?: ImageFormat
): void {
  const old = style.images[index];
  if (!old) throw new FormatError(`${style.path} has no image ${index}`);
  style.images[index] = encodeRaster(image, format ?? old.format);
  for (const w of style.widgets) {
    if (w.type === WidgetType.Hand && w.image === index) {
      w.pivotX = Math.round((w.pivotX * image.width) / old.width);
      w.pivotY = Math.round((w.pivotY * image.height) / old.height);
    }
  }
}

/** Renumber a face (§11): every path and setting.bin. Name slots are left alone, as on hardware. */
export function setFaceId(face: Face, id: number): void {
  if (!Number.isInteger(id) || id < 1 || id > 255)
    throw new FormatError(`face ID ${id} not in 1–255`);
  const five = String(id).padStart(5, '0');
  for (const e of face.entries) {
    e.path = e.path.replace(/SM-R390_\d{5}_256x402/, `SM-R390_${five}_256x402`);
    if (e.kind === 'setting') e.faceId = five;
  }
}

/** Append rasters after every existing image (§13.3 step 1: never insert before them). Returns the first new index. */
export function appendImages(style: StyleEntry, rasters: Raster[]): number {
  const first = style.images.length;
  style.images.push(...rasters);
  return first;
}

/** Append a widget on top of the table (§13.3). Its image references must already exist. Returns its index. */
export function addWidget(style: StyleEntry, widget: Widget): number {
  for (const ref of widgetImages(widget)) {
    if (!(ref >= 0 && ref < style.images.length))
      throw new FormatError(`${style.path} has no image ${ref}`);
  }
  widget.globalIndex = style.widgets.length;
  return style.widgets.push(widget) - 1;
}

/** An alignment target is live when it names an earlier record (§8.2); otherwise it falls back to the panel. */
const liveTarget = (widgets: Widget[], j: number): number | undefined => {
  const w = widgets[j]!;
  if (!('alignCode' in w) || w.alignCode === 0xffff) return undefined;
  return widgets.slice(0, j).some((e) => e.globalIndex === w.alignTarget)
    ? w.alignTarget
    : undefined;
};

/**
 * Remove widget `index` (§13.4). Refuses when a later record is aligned to it. Later global
 * indices and live alignment targets shift down; images only the removed widget used are dropped.
 */
export function removeWidget(style: StyleEntry, index: number): void {
  const gone = style.widgets[index];
  if (!gone) throw new FormatError(`${style.path} has no widget ${index}`);
  const live = style.widgets.map((_, j) => liveTarget(style.widgets, j));
  if (live.some((t, j) => j > index && t === gone.globalIndex))
    throw new FormatError(`${style.path}: a later widget is aligned to widget ${index}`);
  style.widgets.forEach((w, j) => {
    const t = live[j];
    if (t !== undefined && t > gone.globalIndex && 'alignTarget' in w) w.alignTarget = t - 1;
    if (j > index && w.globalIndex > gone.globalIndex) w.globalIndex--;
  });
  style.widgets.splice(index, 1);

  const used = new Set(style.widgets.flatMap(widgetImages));
  const drop = new Set(widgetImages(gone).filter((i) => !used.has(i)));
  if (!drop.size) return;
  if (drop.size === style.images.length)
    throw new FormatError(`${style.path} must keep at least one image`);
  const map: number[] = [];
  style.images = style.images.filter((_, i) => {
    map[i] = i - [...drop].filter((d) => d < i).length;
    return !drop.has(i);
  });
  for (const w of style.widgets) {
    if ('frames' in w) w.frames = w.frames.map((f) => map[f]!);
    if ('image' in w) w.image = map[w.image]!;
  }
}

/**
 * Keep the first `count` selectable styles, as FitFace's custom template does: drop the
 * other styleN.bin entries and their preview frames, and point setting.bin at the survivors.
 */
export function keepStyles(face: Face, count: number): void {
  const all = styles(face);
  if (!(count >= 1 && count <= all.length))
    throw new FormatError(`cannot keep ${count} of ${all.length} styles`);
  const gone = new Set<Entry>(all.slice(count));
  face.entries = face.entries.filter((e) => !gone.has(e));
  const s = setting(face);
  if (s) {
    s.styleCount = count;
    if (s.defaultStyle >= count) s.defaultStyle = 0;
  }
  const thumbs = preview(face);
  if (thumbs) thumbs.frames = thumbs.frames.slice(0, count);
}

/** Set a style's picker thumbnail (§5) from a 256×402 render: area-averaged to 178×280 RGB565, alpha composited on black. */
export function setPreview(face: Face, styleIndex: number, render: RgbaImage): void {
  const thumbs = preview(face);
  if (!thumbs || styleIndex >= thumbs.frames.length)
    throw new FormatError(`no preview frame ${styleIndex}`);
  const { width: sw, height: sh, data: src } = render;
  const out = new Uint8ClampedArray(PREVIEW_WIDTH * PREVIEW_HEIGHT * 4);
  for (let y = 0; y < PREVIEW_HEIGHT; y++) {
    const y0 = Math.floor((y * sh) / PREVIEW_HEIGHT);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / PREVIEW_HEIGHT));
    for (let x = 0; x < PREVIEW_WIDTH; x++) {
      const x0 = Math.floor((x * sw) / PREVIEW_WIDTH);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / PREVIEW_WIDTH));
      const sum = [0, 0, 0];
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * sw + xx) * 4;
          for (let c = 0; c < 3; c++) sum[c]! += (src[i + c]! * src[i + 3]!) / 255;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      out.set([sum[0]! / n, sum[1]! / n, sum[2]! / n, 255], (y * PREVIEW_WIDTH + x) * 4);
    }
  }
  thumbs.frames[styleIndex] = encodeRaster(
    { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, data: out },
    ImageFormat.RGB565
  );
}

type Opt<T, K extends keyof T> = Omit<T, K | 'type' | 'globalIndex'> & Partial<Pick<T, K>>;

/** A numeric Pair (§8.3 type 5) in panel coordinates. Unread bytes are zero; pass it to addWidget(). */
export const pair = (
  w: Opt<PairWidget, 'alignCode' | 'alignTarget' | 'numberFormat' | 'dictionaryBase'>
): PairWidget => ({
  type: WidgetType.Pair,
  globalIndex: 0,
  alignCode: 0,
  alignTarget: 0xffff,
  numberFormat: 0,
  dictionaryBase: 0xffff,
  ...w,
});

/** An Animation (§8.3 type 4) as FitFace appends it: mode 0, repeat 0xFF (the watch loops anyway), source 0. */
export const animation = (
  w: Opt<AnimationWidget, 'source' | 'mode' | 'repeat'>
): AnimationWidget => ({
  type: WidgetType.Animation,
  globalIndex: 0,
  source: 0,
  mode: 0,
  repeat: 0xff,
  ...w,
});
