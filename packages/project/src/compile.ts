// face.json → .bin on a stock skeleton. Every step is a device-proven edit (spec §13): keep one
// style (FitFace's custom template), remove the skeleton widgets the project does not reuse (§13.4),
// rewrite reused widgets and their rasters in place without changing their count (§13.1/§13.2), and
// append new widgets with their own new rasters on top (§13.3). The AOD keeps its shape. Still
// pictures that nothing changing comes between are flattened into one (see flatten.ts), then every
// picture is squeezed into the fewest bytes that draw it the same (see optimize.ts).
import {
  addWidget,
  animation,
  aod,
  appendImages,
  DataSource,
  decodeRaster,
  encodeRaster,
  entryName,
  errorMessage,
  fontBindings,
  ImageFormat,
  keepStyles,
  pair,
  parse,
  preview,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  removeWidget,
  ruleLeavesPanel,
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
  type Issue,
  type Raster,
  type RgbaImage,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { flattenStills } from './flatten.ts';
import { bindFonts, ROM_FAMILIES } from './fonts.ts';
import { optimizePictures } from './optimize.ts';
import { blankComp, digitsItemOf, EMPTY_PART, turnedTextPart } from './turned-text.ts';
import {
  parseColor,
  picturesOf,
  sourceId,
  isTurnable,
  isTurned,
  turnDegrees,
  turnTenths,
  validateProject,
  type Align,
  type Element,
  FORMAT,
  type Project,
  type TextElement,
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
  /**
   * Give back `face` with every picture whole at its own place, as an editor draws and drags it,
   * instead of cut to the panel; `bytes`, the checks and the memory count stay the band's. Default false.
   */
  uncut?: boolean;
  /**
   * Squeeze the band's pictures losslessly once flattened (see `optimizePictures`): it draws the
   * same pixels from fewer bytes. Default true; false gives the bytes compile gave before it, as
   * the PHOSPHOR builds shipped.
   */
  optimize?: boolean;
}

export interface CompileResult {
  bytes: Uint8Array<ArrayBuffer>;
  /** The compiled model (parsed back from `bytes`), or the uncut face with `uncut`. */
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

const KIND_TYPE: Record<Exclude<Element['kind'], 'keep'>, WidgetType> = {
  image: WidgetType.Static,
  digit: WidgetType.Sprite,
  sprite: WidgetType.Sprite,
  text: WidgetType.Pair,
  rule: WidgetType.Rule,
  animation: WidgetType.Animation,
};
/** The widget type a turned element compiles to: text turns as a Comp (type 13), a picture as a Hand (type 2). */
const TURNED_TYPE = { text: WidgetType.Comp, image: WidgetType.Hand };

/** The widget type `e` compiles to. */
const widgetTypeOf = (e: Exclude<Element, { kind: 'keep' }>): WidgetType =>
  isTurnable(e) && isTurned(e) ? TURNED_TYPE[e.kind] : KIND_TYPE[e.kind];

/** Whether `e` takes over widget `w` of its other type: an element turning or standing up. */
const turnsInPlace = (e: Exclude<Element, { kind: 'keep' }>, w: Widget) =>
  isTurnable(e) && (w.type === KIND_TYPE[e.kind] || w.type === TURNED_TYPE[e.kind]);

/**
 * The widget at `slot` of `style` for `e`, swapped in place for a fresh one of its other type when
 * `e` turns or stands up, keeping its pictures, its draw order and the place later widgets align to.
 */
function retyped(style: StyleEntry, slot: number, e: Exclude<Element, { kind: 'keep' }>): Widget {
  const w = style.widgets[slot]!;
  if (w.type === widgetTypeOf(e) || !turnsInPlace(e, w)) return w;
  const swapped = { ...fresh(e, widgetImages(w)), globalIndex: w.globalIndex };
  style.widgets[slot] = swapped;
  return swapped;
}

/** Whether `e` is a turned picture, which turns about its whole picture's centre and so stays uncut. */
const turnsAboutItsCentre = (e: Exclude<Element, { kind: 'keep' }>) =>
  e.kind === 'image' && isTurned(e);

/** Align codes that place a box against another one's width (§8.2). */
const CENTRED = 2;
const RIGHT = 3;
/** Matte: pixels fainter than this stay see-through (palette entry 0). */
const CLEAR = 24;

const alignWords = (a: Align | undefined): [number, number] =>
  a === undefined
    ? [0, 0xffff]
    : typeof a === 'object'
      ? [a.code, a.target]
      : [{ left: 1, center: 2, right: 3 }[a], 0];

/** Unchanged pixels keep the skeleton's raster bytes: re-encoding Indexed8 would requantise them. */
const sameRgba = (a: RgbaImage, b: RgbaImage) =>
  a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);

const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Compile a project onto its skeleton's bytes. Throws `CompileError` when the project is invalid,
 * an asset does not fit its slot, or the result fails a safety check: `validate` errors, a round
 * trip that is not byte-identical, or a structural change against the skeleton (header, directory,
 * font bindings, locale tables, setting.bin, AOD shape). Pictures that hang past the panel are cut
 * to the part it shows (see `cutToPanel`), and still pictures stacked with nothing changing between
 * them become one (see `flattenStills`) and are squeezed (see `optimizePictures`); the `uncut` face
 * keeps every layer.
 */
export function compile(
  project: Project,
  assets: Assets,
  skeleton: Uint8Array,
  options: CompileOptions = {}
): CompileResult {
  const schema = validateProject(project);
  if (schema.length) throw new CompileError(schema.map((i) => `${i.path}: ${i.message}`));
  const { face, warnings } = assembled(project, assets, skeleton, options, true);
  const problems: string[] = [];
  const bytes = serialize(face);
  const issues = validate(bytes);
  for (const i of issues)
    (refuses(i, options.allowBigMemory === true) ? problems : warnings).push(
      `validate ${i.code}: ${i.message}`
    );
  const back = parse(bytes);
  if (!eq(serialize(back), bytes)) problems.push('round trip is not byte-identical');
  const reference = parse(skeleton);
  bindFonts(reference, project);
  problems.push(...structureDiff(back, reference));
  if (problems.length) throw new CompileError(problems);
  const shown = options.uncut ? assembled(project, assets, skeleton, options, false).face : back;
  return { bytes, face: shown, warnings };
}

/**
 * The face `project` makes on its skeleton, its pictures cut to the panel when `toPanel`, with the
 * warnings found on the way. Throws `CompileError` when the project does not fit the skeleton.
 */
function assembled(
  project: Project,
  assets: Assets,
  skeleton: Uint8Array,
  options: CompileOptions,
  toPanel: boolean
): { face: Face; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  const face = parse(skeleton);
  keepStyles(face, 1);
  setFaceId(face, project.faceId);
  problems.push(...bindFonts(face, project));
  const bindings = fontBindings(face);
  const digitsItem = digitsItemOf(face);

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
      else if (w && e.kind !== 'keep' && w.type !== widgetTypeOf(e) && !turnsInPlace(e, w))
        problems.push(
          `${at(e)}: skeleton widget ${e.reuse} is ${WidgetType[w.type]}, not a ${e.kind}`
        );
    }
    if (list === 'aod' && reused.size !== skel.length)
      problems.push(
        `aod: every skeleton AOD widget (0–${skel.length - 1}) must be reused; its shape is not editable`
      );
    if (problems.length) return;
    const unreusedHighestFirst = [...skel.keys()].filter((i) => !reused.has(i)).toReversed();
    for (const i of unreusedHighestFirst) {
      try {
        removeWidget(style, i);
      } catch (err) {
        problems.push(`${list}: cannot drop skeleton widget ${i}: ${errorMessage(err)}`);
        return;
      }
    }

    const skeletonImages = style.images.slice();
    const slotUses = style.widgets.flatMap(widgetImages);
    const sharesSlots = (w: Widget) =>
      widgetImages(w).some((slot) => slotUses.indexOf(slot) !== slotUses.lastIndexOf(slot));
    const showsSkeletonPictures = (w: Widget, frames: readonly RgbaImage[]) =>
      widgetImages(w).every((slot, i) => {
        const frame = frames[i];
        return frame !== undefined && sameRgba(decodeRaster(skeletonImages[slot]!), frame);
      });
    /**
     * A reused widget keeps its pictures whole when they are the skeleton's own (stock faces hang
     * some past the panel) or shared with another widget, which draws them at its own place.
     */
    const cutFor = (
      e: Exclude<Element, { kind: 'keep' }>,
      w: Widget | undefined,
      whole: readonly RgbaImage[]
    ): Cut => {
      const uncut = { dx: 0, dy: 0, frames: whole, offPanel: false };
      if (!toPanel || whole.length === 0 || turnsAboutItsCentre(e)) return uncut;
      if (w && (sharesSlots(w) || showsSkeletonPictures(w, whole))) return uncut;
      const part = cutToPanel(sameSized(whole), e.x, e.y);
      const changes = part.frames.some((frame, i) => frame !== whole[i]);
      if (changes && placedAgainstAnchor(e, w))
        throw new Error(
          'a centred or right-aligned picture must fit inside the panel; drop its align to cut it'
        );
      return part;
    };

    const writerOfSlot = new Map<number, string>();
    const appendedIndexOf = new Map<string, number>();
    let background: RgbaImage | undefined;
    let reusedSoFar = 0;
    for (const element of elements) {
      const reusedSlot = element.reuse === undefined ? undefined : reusedSoFar++;
      if (element.kind === 'keep') continue;
      const w = reusedSlot === undefined ? undefined : retyped(style, reusedSlot, element);
      let e = element;
      const pics = picturesOf(e);
      const fmt = 'format' in e ? e.format : undefined;
      const matte = 'matte' in e && e.matte === true;
      let refs: number[] = [];
      try {
        const cut = cutFor(
          e,
          w,
          pics.map((path) => assets(path))
        );
        if (cut.offPanel)
          warnings.push(`${at(e)}: lies wholly off the panel; the band never shows it`);
        e = { ...e, x: e.x + cut.dx, y: e.y + cut.dy };
        const { x, y } = e;
        const picture = (i: number): RgbaImage => {
          const img = cut.frames[i]!;
          if (!matte) return img;
          if (!background) throw new Error('matte needs a full-panel image as the first element');
          return matteOnto(background, img, x, y);
        };
        const keyOf = (i: number, format: ImageFormat) => {
          const { width, height } = cut.frames[i]!;
          return `${pics[i]}|${format}|${matte ? `${x},${y}` : ''}|${cut.dx},${cut.dy},${width}x${height}`;
        };
        if (w) {
          const slots = widgetImages(w);
          if (slots.length !== pics.length)
            throw new Error(
              `reuses ${WidgetType[w.type]} ${e.reuse} with ${slots.length} images, got ${pics.length} (a reused widget keeps its image count, §13.2)`
            );
          slots.forEach((slot, i) => {
            const cur = style.images[slot]!;
            const format = matte ? ImageFormat.Indexed8 : fmt ? FORMAT[fmt] : cur.format;
            const key = keyOf(i, format);
            const prev = writerOfSlot.get(slot);
            if (prev !== undefined && prev !== key)
              throw new Error(`shares raster ${slot} with another element but gives it ${pics[i]}`);
            if (prev !== undefined) return;
            writerOfSlot.set(slot, key);
            const img = picture(i);
            const unchanged = format === cur.format && sameRgba(decodeRaster(cur), img);
            if (!unchanged) style.images[slot] = encodeRaster(img, format);
          });
        } else {
          const format = matte
            ? ImageFormat.Indexed8
            : FORMAT[fmt ?? (e.kind === 'image' ? 'rgb565' : 'rgb565a')];
          refs = pics.map((_, i) => {
            const key = keyOf(i, format);
            let ref = appendedIndexOf.get(key);
            if (ref === undefined) {
              ref = appendImages(style, [encodeRaster(picture(i), format)]);
              appendedIndexOf.set(key, ref);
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
      applyFields(e, widget, { bindings, digitsItem, pictures: style.images }, (m) =>
        problems.push(`${at(e)}: ${m}`)
      );
      if (!w) addWidget(style, widget);
      if (element === elements[0] && e.kind === 'image') {
        const whole = decodeRaster(style.images[widgetImages(widget)[0]!]!);
        const [bg] = cutToPanel([whole], e.x, e.y).frames;
        if (bg?.width === PANEL_WIDTH && bg.height === PANEL_HEIGHT) background = bg;
      }
    }
  };

  build('style', styles(face)[0]!);
  build('aod', aod(face)!);
  if (problems.length) throw new CompileError(problems);
  if (toPanel && appendsToTheStyle(project)) {
    flattenStills(styles(face)[0]!);
    if (options.optimize !== false) optimizePictures(styles(face)[0]!);
  }

  if (project.preview) {
    const img = assets(project.preview);
    if (img.width === PREVIEW_WIDTH && img.height === PREVIEW_HEIGHT) {
      const thumbs = preview(face);
      if (!thumbs) throw new CompileError(['preview: the skeleton has no preview.bin']);
      const cur = thumbs.frames[0];
      if (!cur || !sameRgba(decodeRaster(cur), img))
        thumbs.frames[0] = encodeRaster(img, ImageFormat.RGB565);
    } else if (img.width === PANEL_WIDTH && img.height === PANEL_HEIGHT) setPreview(face, 0, img);
    else
      throw new CompileError([
        `preview: ${project.preview} is ${img.width}×${img.height}, not 178×280 or 256×402`,
      ]);
  } else if (options.renderPreview) setPreview(face, 0, options.renderPreview(face));
  else warnings.push("preview: no preview asset or renderer; kept the skeleton's thumbnail");

  return { face, warnings };
}

/**
 * Whether `project` adds an element of its own to the style. A stock face decompiled and compiled
 * back adds none, so its still pictures are never flattened and it stays byte for byte.
 */
const appendsToTheStyle = (project: Project) => project.style.some((e) => e.reuse === undefined);

/**
 * Stricter than validate(): a font index past the style's bindings and picture memory over 800 KiB
 * are refusals here, not warnings.
 */
const refuses = (i: Issue, allowBigMemory: boolean): boolean =>
  i.severity === 'error' ||
  i.code === 'font_index' ||
  (i.code === 'picture_memory' && !allowBigMemory);

/** An element with a place on the panel: all but the skeleton widgets kept byte for byte. */
type Placed = Exclude<Element, { kind: 'keep' }>;

/** A picture element's frames as the band gets them, and how far cutting them moved their corner. */
interface Cut {
  readonly dx: number;
  readonly dy: number;
  readonly frames: readonly RgbaImage[];
  /** Every frame lies wholly off the panel. */
  readonly offPanel: boolean;
}

/** `image`'s `width` × `height` pixels from (`left`, `top`); `image` itself when that is all of it. */
function cropped(
  image: RgbaImage,
  left: number,
  top: number,
  width: number,
  height: number
): RgbaImage {
  if (left === 0 && top === 0 && width === image.width && height === image.height) return image;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((top + row) * image.width + left) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}

/**
 * `frames` grown with see-through pixels at the right and bottom to the largest width and height
 * among them, each drawn the same. The band sizes a picture widget once, by the frame it shows
 * first: a larger frame later is clipped to that size and a smaller one leaves the old frame's
 * pixels behind (emulator, face 231), so every frame of a widget must be one size.
 */
function sameSized(frames: readonly RgbaImage[]): readonly RgbaImage[] {
  const width = Math.max(...frames.map((f) => f.width));
  const height = Math.max(...frames.map((f) => f.height));
  return frames.map((frame) => {
    if (frame.width === width && frame.height === height) return frame;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < frame.height; row++)
      data.set(
        frame.data.subarray(row * frame.width * 4, (row + 1) * frame.width * 4),
        row * width * 4
      );
    return { width, height, data };
  });
}

/**
 * `frames`, drawn from their top-left corner at (`x`, `y`), cut to the part the panel shows. Every
 * frame loses the same rows and columns at the top and left, so the frames keep the one corner the
 * firmware draws each of them from, moved by `dx`, `dy`. Frames wholly off the panel keep one pixel
 * each, where they are, which the band never shows; a frame off the panel while others show is refused.
 */
function cutToPanel(frames: readonly RgbaImage[], x: number, y: number): Cut {
  const dx = Math.max(0, -x);
  const dy = Math.max(0, -y);
  const parts = frames.map((frame) => ({
    frame,
    width: Math.min(frame.width, PANEL_WIDTH - x) - dx,
    height: Math.min(frame.height, PANEL_HEIGHT - y) - dy,
  }));
  const shows = parts.map(({ width, height }) => width > 0 && height > 0);
  if (!shows.includes(true))
    return { dx: 0, dy: 0, frames: frames.map((f) => cropped(f, 0, 0, 1, 1)), offPanel: true };
  const hidden = shows.indexOf(false);
  if (hidden >= 0)
    throw new Error(
      `frame ${hidden} lies wholly off the panel while others show; move the element so every frame shows`
    );
  return {
    dx,
    dy,
    frames: parts.map(({ frame, width, height }) => cropped(frame, dx, dy, width, height)),
    offPanel: false,
  };
}

/** Whether a picture is placed against another box (centred or right-aligned, §8.2), not at its x. */
function placedAgainstAnchor(e: Placed, w: Widget | undefined): boolean {
  if (e.kind !== 'image') return false;
  const widgetCode = w?.type === WidgetType.Static ? w.alignCode : 0;
  const [code] = e.align === undefined ? [widgetCode] : alignWords(e.align);
  return code === CENTRED || code === RIGHT;
}

/** A new widget for an appended element, before its fields are applied. */
function fresh(e: Exclude<Element, { kind: 'keep' }>, refs: number[]): Widget {
  switch (e.kind) {
    case 'image': {
      const placed = { source: 0, globalIndex: 0, x: 0, y: 0, alignCode: 0, alignTarget: 0xffff };
      const image = refs[0]!;
      return isTurned(e)
        ? {
            ...placed,
            type: WidgetType.Hand,
            pivotX: 0,
            pivotY: 0,
            startAngle: 0,
            endAngle: 0,
            image,
          }
        : { ...placed, type: WidgetType.Static, image, interaction: 0 };
    }
    case 'digit':
    case 'sprite':
      return { type: WidgetType.Sprite, source: 0, globalIndex: 0, x: 0, y: 0, frames: refs };
    case 'animation':
      return animation({ x: 0, y: 0, periodMs: 0, frames: refs });
    case 'text':
      return isTurned(e)
        ? blankComp()
        : pair({ source: 0, x: 0, y: 0, width: 0, height: 0, color: 0, font: 0 });
    default:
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

/** The font_N.bin binding text `e` draws with, or `undefined` after reporting that it has none. */
function boundFont(
  e: TextElement,
  bindings: Map<number, FontBindingEntry>,
  problem: (m: string) => void
): number | undefined {
  const { selector, size, binding } = e.font;
  const matches = [...bindings].filter(([, b]) => b.selector === selector && b.pixelSize === size);
  const font = binding ?? matches[0]?.[0];
  if (font !== undefined && matches.some(([n]) => n === font)) return font;
  problem(
    `the skeleton binds no font selector ${selector} size ${size}${binding === undefined ? '' : ` as font_${binding}.bin`} (it binds ${[...bindings].map(([n, b]) => `font_${n}: ${b.selector}/${b.pixelSize}`).join(', ')}; new text can also use the ROM fonts in ROM_FONTS: ${ROM_FAMILIES.join(', ')}, see packages/project/README.md)`
  );
  return undefined;
}

/** What writing an element's fields needs from its face: its font bindings, digits item and pictures. */
interface FieldContext {
  bindings: Map<number, FontBindingEntry>;
  digitsItem: number | undefined;
  pictures: readonly Raster[];
}

/** Write an element's fields over its widget (images are already in place). */
function applyFields(
  e: Exclude<Element, { kind: 'keep' }>,
  w: Widget,
  { bindings, digitsItem, pictures }: FieldContext,
  problem: (m: string) => void
): void {
  const src = 'source' in e && e.source !== undefined ? sourceId(e.source)! : undefined;
  if (e.kind === 'image' && w.type === WidgetType.Static) {
    [w.alignCode, w.alignTarget] =
      e.align === undefined ? [w.alignCode, w.alignTarget] : alignWords(e.align);
    Object.assign(w, { x: e.x, y: e.y, interaction: e.interaction ?? 0, source: src ?? 0 });
  } else if (e.kind === 'image' && w.type === WidgetType.Hand) {
    if (src !== undefined || e.interaction)
      problem('a turned picture takes no source or interaction');
    const picture = pictures[w.image]!;
    if (picture.format === ImageFormat.Indexed8)
      problem(
        'a turned picture cannot be indexed8 or matte: the firmware draws a turned palette as nothing'
      );
    const angle = turnDegrees(e.rotation);
    [w.alignCode, w.alignTarget] = e.align === undefined ? [0, 0xffff] : alignWords(e.align);
    Object.assign(w, {
      x: e.x,
      y: e.y,
      source: DataSource.Battery,
      pivotX: Math.trunc(picture.width / 2),
      pivotY: Math.trunc(picture.height / 2),
      startAngle: angle,
      endAngle: angle,
    });
  } else if ((e.kind === 'digit' || e.kind === 'sprite') && w.type === WidgetType.Sprite) {
    Object.assign(w, { x: e.x, y: e.y, source: src });
  } else if (e.kind === 'animation' && w.type === WidgetType.Animation) {
    Object.assign(w, { x: e.x, y: e.y, periodMs: Math.round(1000 / e.fps) });
  } else if (e.kind === 'text' && w.type === WidgetType.Comp) {
    const font = boundFont(e, bindings, problem);
    const part = turnedTextPart(e, src, digitsItem, problem);
    if (font === undefined || part === undefined) return;
    const [alignCode, alignTarget] = alignWords(e.align);
    Object.assign(w, {
      x: e.x,
      y: e.y,
      width: e.width,
      height: e.height,
      alignCode,
      alignTarget,
      color: parseColor(e.color),
      rotation: turnTenths(e.rotation),
      font,
      parts: [part, EMPTY_PART, EMPTY_PART, EMPTY_PART],
    });
  } else if (e.kind === 'text' && w.type === WidgetType.Pair) {
    const font = boundFont(e, bindings, problem);
    if (font === undefined) return;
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
      if (a < CLEAR) continue;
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

/** setting.bin bytes compile may change: face ID digits (0x10..0x14), style count (0x34), default style (0x35). */
const EDITABLE_SETTING_BYTES = new Set([0x10, 0x11, 0x12, 0x13, 0x14, 0x34, 0x35]);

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
  if (diff.some((i) => !EDITABLE_SETTING_BYTES.has(i)))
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
