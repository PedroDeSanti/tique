// face.json → .bin on a stock skeleton. Every step is a device-proven edit (spec §13): keep one
// style (FitFace's custom template), remove the skeleton widgets the project does not reuse (§13.4),
// rewrite reused widgets and their rasters in place without changing their count (§13.1/§13.2), and
// append new widgets with their own new rasters on top (§13.3). The AOD keeps its shape.
import {
  addWidget,
  animation,
  aod,
  appendImages,
  decodeRaster,
  encodeRaster,
  entryName,
  ImageFormat,
  keepStyles,
  pair,
  parse,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  removeWidget,
  serialize,
  serializeEntry,
  setFaceId,
  setPreview,
  setting,
  styles,
  validate,
  WidgetType,
  widgetImages,
  type Face,
  type FontBindingEntry,
  type PreviewEntry,
  type Raster,
  type RgbaImage,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import {
  parseColor,
  ruleLeavesPanel,
  sourceId,
  validateProject,
  type Align,
  type Element,
  type Format,
  type Project,
} from './schema.ts';

/** Loads an asset by its path relative to `assets/`. Throws if it is missing. */
export type Assets = (path: string) => RgbaImage;

export interface CompileOptions {
  /** Draws a 256×402 picker thumbnail when the project has no `preview`. */
  renderPreview?: (face: Face) => RgbaImage;
  /**
   * Allow picture memory over 800 KiB per style/AOD (vendor max 725,188 B; the 3 MiB heap is shared
   * with LVGL, so more is unproven). Default false: compile refuses.
   */
  allowBigMemory?: boolean;
}

export interface CompileResult {
  bytes: Uint8Array;
  /** The compiled model (parsed back from `bytes`). */
  face: Face;
  /** Non-blocking findings: validation warnings, corner mask, preview fallback. */
  warnings: string[];
}

/** A project that cannot be compiled safely; `problems` lists every reason. */
export class CompileError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('\n'));
  }
}

const FORMAT: Record<Format, ImageFormat> = {
  rgb565: ImageFormat.RGB565,
  rgb565a: ImageFormat.RGB565A,
  indexed8: ImageFormat.Indexed8,
};
const KIND_TYPE: Record<Exclude<Element['kind'], 'keep'>, WidgetType> = {
  image: WidgetType.Static,
  digit: WidgetType.Sprite,
  sprite: WidgetType.Sprite,
  text: WidgetType.Pair,
  rule: WidgetType.Rule,
  animation: WidgetType.Animation,
};
/** Matte: pixels fainter than this stay see-through (palette entry 0). */
const CLEAR = 24;
/**
 * Stock full-bleed backgrounds (00096 and 30 others) blank this many px per row at each corner,
 * rows 0..18 from the top/bottom edge: the panel's rounded corners.
 */
export const CORNER = [19, 16, 14, 12, 10, 9, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1, 1, 1];

const alignWords = (a: Align | undefined): [number, number] =>
  a === undefined
    ? [0, 0xffff]
    : typeof a === 'object'
      ? [a.code, a.target]
      : [{ left: 1, center: 2, right: 3 }[a], 0];

const sameRgba = (a: RgbaImage, b: RgbaImage) =>
  a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Compile a project onto its skeleton's bytes. Throws `CompileError` when the project is invalid,
 * an asset does not fit its slot, or the result fails a safety check: `validate` errors, a round
 * trip that is not byte-identical, or a structural change against the skeleton (header, directory,
 * font bindings, locale tables, setting.bin, AOD shape).
 */
export function compile(
  project: Project,
  assets: Assets,
  skeleton: Uint8Array,
  options: CompileOptions = {}
): CompileResult {
  const schema = validateProject(project);
  if (schema.length) throw new CompileError(schema.map((i) => `${i.path}: ${i.message}`));
  const problems: string[] = [];
  const warnings: string[] = [];
  const base = parse(skeleton);
  const face = parse(skeleton);
  keepStyles(face, 1);
  setFaceId(face, project.faceId);
  const bindings = new Map(
    face.entries
      .filter((e): e is FontBindingEntry => e.kind === 'fontBinding')
      .map((e) => [Number(/font_(\d+)\.bin$/.exec(entryName(e.path))?.[1]), e] as const)
  );

  const build = (list: 'style' | 'aod', style: StyleEntry) => {
    const elements = project[list];
    const at = (e: Element) => `${list}.${e.id}`;
    const skel = style.widgets.slice();
    const reused = new Set(elements.flatMap((e) => (e.reuse === undefined ? [] : [e.reuse])));
    for (const e of elements) {
      const w = e.reuse === undefined ? undefined : skel[e.reuse];
      if (e.reuse !== undefined && !w)
        problems.push(`${at(e)}: the skeleton ${list} has no widget ${e.reuse}`);
      else if (w && e.kind === 'keep' && WidgetType[w.type] !== e.type)
        problems.push(
          `${at(e)}: skeleton widget ${e.reuse} is ${WidgetType[w.type]}, not ${e.type}`
        );
      else if (w && e.kind !== 'keep' && w.type !== KIND_TYPE[e.kind])
        problems.push(
          `${at(e)}: skeleton widget ${e.reuse} is ${WidgetType[w.type]}, not a ${e.kind}`
        );
    }
    if (list === 'aod' && reused.size !== skel.length)
      problems.push(
        `aod: every skeleton AOD widget (0–${skel.length - 1}) must be reused; its shape is not editable`
      );
    if (problems.length) return;
    // Remove what the project does not reuse, highest index first (§13.4).
    for (let i = skel.length - 1; i >= 0; i--) {
      if (reused.has(i)) continue;
      try {
        removeWidget(style, i);
      } catch (err) {
        problems.push(`${list}: cannot drop skeleton widget ${i}: ${errorMessage(err)}`);
        return;
      }
    }

    const slotKey = new Map<number, string>(); // reused raster slot → what wrote it
    const appended = new Map<string, number>(); // new raster key → image index
    let under: RgbaImage | undefined; // the background, for matte
    let next = 0; // reused widgets keep their order, so the k-th reused element is widget k
    for (const e of elements) {
      const w = e.reuse === undefined ? undefined : style.widgets[next++]!;
      if (e.kind === 'keep') continue;
      const pics = 'images' in e ? e.images : e.kind === 'image' ? [e.image] : [];
      const fmt = 'format' in e ? e.format : undefined;
      const matte = 'matte' in e && e.matte === true;
      const picture = (path: string): RgbaImage => {
        const img = assets(path);
        if (!matte) return img;
        if (!under) throw new Error('matte needs a full-panel image as the first element');
        return matteOnto(under, img, e.x, e.y);
      };
      let refs: number[] = [];
      try {
        if (w) {
          const slots = widgetImages(w);
          if (slots.length !== pics.length)
            throw new Error(
              `reuses ${WidgetType[w.type]} ${e.reuse} with ${slots.length} images, got ${pics.length} (a reused widget keeps its image count, §13.2)`
            );
          slots.forEach((slot, i) => {
            const cur = style.images[slot]!;
            const format = matte ? ImageFormat.Indexed8 : fmt ? FORMAT[fmt] : cur.format;
            const key = `${pics[i]}|${format}|${matte ? `${e.x},${e.y}` : ''}`;
            const prev = slotKey.get(slot);
            if (prev !== undefined && prev !== key)
              throw new Error(`shares raster ${slot} with another element but gives it ${pics[i]}`);
            if (prev !== undefined) return;
            slotKey.set(slot, key);
            const img = picture(pics[i]!);
            // Unchanged pixels keep the skeleton's raster bytes (Indexed8 would requantise).
            if (!(format === cur.format && sameRgba(decodeRaster(cur), img)))
              style.images[slot] = encodeRaster(img, format);
          });
        } else {
          const format = matte
            ? ImageFormat.Indexed8
            : FORMAT[fmt ?? (e.kind === 'image' ? 'rgb565' : 'rgb565a')];
          refs = pics.map((p) => {
            const key = `${p}|${format}|${matte ? `${e.x},${e.y}` : ''}`;
            let ref = appended.get(key);
            if (ref === undefined) {
              ref = appendImages(style, [encodeRaster(picture(p), format)]);
              appended.set(key, ref);
            }
            return ref;
          });
        }
      } catch (err) {
        problems.push(`${at(e)}: ${errorMessage(err)}`);
        continue;
      }
      const widget = w ?? fresh(e, refs);
      if (
        e.kind === 'rule' &&
        w?.type === WidgetType.Rule &&
        ruleLeavesPanel(e.y, e.y2, e.thickness) &&
        [w.x1, w.y1, w.x2, w.y2, w.thickness].join() !== [e.x, e.y, e.x2, e.y2, e.thickness].join()
      )
        problems.push(`${at(e)}: a Rule stroke must stay inside rows 0–401 (boot loop, §8.3)`);
      applyFields(e, widget, bindings, (m) => problems.push(`${at(e)}: ${m}`));
      if (!w) addWidget(style, widget);
      if (e === elements[0] && e.kind === 'image') {
        const bg = decodeRaster(style.images[widgetImages(widget)[0]!]!);
        if (bg.width === PANEL_WIDTH && bg.height === PANEL_HEIGHT) under = bg;
      }
      for (const p of new Set(pics))
        if (litCorner(assets(p), e.kind === 'image' ? originX(e, assets(p).width) : e.x, e.y))
          warnings.push(`${at(e)}: ${p} lights the panel's rounded corner (CORNER mask)`);
    }
  };

  build('style', styles(face)[0]!);
  build('aod', aod(face)!);
  if (problems.length) throw new CompileError(problems);

  const preview = face.entries.find((e): e is PreviewEntry => e.kind === 'preview');
  if (project.preview) {
    const img = assets(project.preview);
    if (img.width === PREVIEW_WIDTH && img.height === PREVIEW_HEIGHT) {
      const cur = preview?.frames[0];
      if (!cur || !sameRgba(decodeRaster(cur), img))
        preview!.frames[0] = encodeRaster(img, ImageFormat.RGB565);
    } else if (img.width === PANEL_WIDTH && img.height === PANEL_HEIGHT) setPreview(face, 0, img);
    else
      throw new CompileError([
        `preview: ${project.preview} is ${img.width}×${img.height}, not 178×280 or 256×402`,
      ]);
  } else if (options.renderPreview) setPreview(face, 0, options.renderPreview(face));
  else warnings.push("preview: no preview asset or renderer; kept the skeleton's thumbnail");

  const bytes = serialize(face);
  const issues = validate(bytes);
  for (const i of issues)
    // Stricter than validate(): a font index past the style's bindings and picture memory over
    // 800 KiB are refusals here, not warnings.
    (i.severity === 'error' ||
    i.code === 'font_index' ||
    (i.code === 'picture_memory' && !options.allowBigMemory)
      ? problems
      : warnings
    ).push(`validate ${i.code}: ${i.message}`);
  const back = parse(bytes);
  if (!eq(serialize(parse(serialize(back))), bytes))
    problems.push('round trip is not byte-identical');
  problems.push(...structureDiff(back, base));
  if (problems.length) throw new CompileError(problems);
  return { bytes, face: back, warnings };
}

/** A new widget for an appended element, before its fields are applied. */
function fresh(e: Exclude<Element, { kind: 'keep' }>, refs: number[]): Widget {
  switch (e.kind) {
    case 'image':
      return {
        type: WidgetType.Static,
        source: 0,
        globalIndex: 0,
        x: 0,
        y: 0,
        alignCode: 0,
        alignTarget: 0xffff,
        image: refs[0]!,
        interaction: 0,
      };
    case 'digit':
    case 'sprite':
      return { type: WidgetType.Sprite, source: 0, globalIndex: 0, x: 0, y: 0, frames: refs };
    case 'animation':
      return animation({ x: 0, y: 0, periodMs: 0, frames: refs });
    case 'text':
      return pair({ source: 0, x: 0, y: 0, width: 0, height: 0, color: 0, font: 0 });
    default: // rule
      return {
        type: WidgetType.Rule,
        source: 0,
        globalIndex: 0,
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
        color: 0,
        thickness: 0,
        rounded: 0,
      };
  }
}

/** Write an element's fields over its widget (images are already in place). */
function applyFields(
  e: Exclude<Element, { kind: 'keep' }>,
  w: Widget,
  bindings: Map<number, FontBindingEntry>,
  problem: (m: string) => void
): void {
  const src = 'source' in e && e.source !== undefined ? sourceId(e.source)! : undefined;
  if (e.kind === 'image' && w.type === WidgetType.Static) {
    [w.alignCode, w.alignTarget] =
      e.align === undefined ? [w.alignCode, w.alignTarget] : alignWords(e.align);
    Object.assign(w, { x: e.x, y: e.y, interaction: e.interaction ?? 0, source: src ?? 0 });
  } else if ((e.kind === 'digit' || e.kind === 'sprite') && w.type === WidgetType.Sprite) {
    Object.assign(w, { x: e.x, y: e.y, source: src });
  } else if (e.kind === 'animation' && w.type === WidgetType.Animation) {
    Object.assign(w, { x: e.x, y: e.y, periodMs: Math.round(1000 / e.fps) });
  } else if (e.kind === 'text' && w.type === WidgetType.Pair) {
    const { selector, size, binding } = e.font;
    const matches = [...bindings].filter(
      ([, b]) => b.selector === selector && b.pixelSize === size
    );
    const font = binding ?? matches[0]?.[0];
    if (font === undefined || !matches.some(([n]) => n === font))
      return problem(
        `the skeleton binds no font selector ${selector} size ${size}${binding === undefined ? '' : ` as font_${binding}.bin`} (it binds ${[...bindings].map(([n, b]) => `font_${n}: ${b.selector}/${b.pixelSize}`).join(', ')})`
      );
    const [alignCode, alignTarget] = alignWords(e.align);
    Object.assign(w, {
      x: e.x,
      y: e.y,
      width: e.width,
      height: e.height,
      alignCode,
      alignTarget,
      color: parseColor(e.color),
      font,
      numberFormat: e.numberFormat,
      dictionaryBase: e.dictionary ?? 0xffff,
      source: src,
    });
  } else if (e.kind === 'rule' && w.type === WidgetType.Rule) {
    Object.assign(w, {
      x1: e.x,
      y1: e.y,
      x2: e.x2,
      y2: e.y2,
      color: parseColor(e.color),
      thickness: e.thickness,
      rounded: typeof e.rounded === 'number' ? e.rounded : e.rounded ? 1 : 0,
      source: src,
    });
  }
}

/** The opaque-patch recipe: `art` over the background beneath it; faint pixels see-through. */
function matteOnto(under: RgbaImage, art: RgbaImage, x: number, y: number): RgbaImage {
  const out = new Uint8ClampedArray(art.width * art.height * 4);
  for (let py = 0; py < art.height; py++) {
    for (let px = 0; px < art.width; px++) {
      const o = (py * art.width + px) * 4;
      const a = art.data[o + 3]!;
      if (a < CLEAR) continue; // stays (0,0,0,0)
      const ux = x + px;
      const uy = y + py;
      const inside = ux >= 0 && uy >= 0 && ux < under.width && uy < under.height;
      const u = (uy * under.width + ux) * 4;
      for (let c = 0; c < 3; c++) {
        const bg = inside ? under.data[u + c]! : 0;
        out[o + c] = art.data[o + c]! * (a / 255) + bg * (1 - a / 255);
      }
      out[o + 3] = 255;
    }
  }
  return { width: art.width, height: art.height, data: out };
}

const originX = (e: { x: number; align?: Align }, w: number) => {
  const [code, target] = alignWords(e.align);
  if (code === 0xffff || target !== 0) return e.x;
  return code === 2 ? e.x + (PANEL_WIDTH - w) / 2 : code === 3 ? e.x + PANEL_WIDTH - w : e.x;
};

/** True when `img` drawn at (x, y) lights a visible pixel inside the rounded-corner mask. */
function litCorner(img: RgbaImage, x: number, y: number): boolean {
  for (let py = 0; py < img.height; py++) {
    const row = y + py;
    const d = Math.min(row, PANEL_HEIGHT - 1 - row);
    if (d < 0 || d >= CORNER.length) continue;
    for (let px = 0; px < img.width; px++) {
      const col = x + px;
      if (
        col < 0 ||
        col >= PANEL_WIDTH ||
        (col >= CORNER[d]! && PANEL_WIDTH - 1 - col >= CORNER[d]!)
      )
        continue;
      const o = (py * img.width + px) * 4;
      if (img.data[o + 3]! > 0 && Math.max(img.data[o]!, img.data[o + 1]!, img.data[o + 2]!) > 40)
        return true;
    }
  }
  return false;
}

const names = (f: Face) => f.entries.map((e) => entryName(e.path));

/** What must not change against the skeleton: header, directory order, bindings, tables, setting, AOD shape. */
export function structureDiff(face: Face, skeleton: Face): string[] {
  const out: string[] = [];
  if (face.version !== skeleton.version || !eq(face.headerReserved, skeleton.headerReserved))
    out.push('header constants changed');
  const expected = names(skeleton).filter((n) => !/^style[1-9]\.bin$/.test(n));
  if (JSON.stringify(names(face)) !== JSON.stringify(expected))
    out.push(`directory order ${names(face).join(',')} ≠ ${expected.join(',')}`);
  for (const e of face.entries) {
    if (e.kind !== 'fontBinding' && e.kind !== 'localeTable') continue;
    const s = skeleton.entries.find((x) => entryName(x.path) === entryName(e.path))!;
    if (!eq(serializeEntry(e), serializeEntry(s))) out.push(`${entryName(e.path)} changed`);
  }
  const a = serializeEntry(setting(face)!);
  const b = serializeEntry(setting(skeleton)!);
  const diff = [...a.keys()].filter((i) => a[i] !== b[i]);
  // Allowed: face ID digits (0x10..0x14), style count (0x34), default style (0x35).
  if (diff.some((i) => !(i >= 0x10 && i < 0x15) && i !== 0x34 && i !== 0x35))
    out.push(`setting.bin differs at ${diff.map((i) => `0x${i.toString(16)}`).join(',')}`);
  const [s, k] = [aod(face)!, aod(skeleton)!];
  if (s.widgets.length !== k.widgets.length || s.images.length !== k.images.length)
    out.push('aod widget/image count changed');
  if (s.images.some((r: Raster, i) => r.format !== k.images[i]?.format))
    out.push('aod formats changed');
  if (s.fontCount !== k.fontCount) out.push('aod font count changed');
  if (styles(face)[0]!.fontCount !== styles(skeleton)[0]!.fontCount)
    out.push('style0 font count changed');
  return out;
}
