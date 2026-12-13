// .bin → face.json + assets. Every widget becomes an element that reuses itself, so compiling the
// result onto the same bytes as skeleton gives the same face back. What does not round-trip
// semantically is listed in ../README.md ("Decompile").
import {
  aod,
  FormatError,
  dataSourceName,
  decodeRaster,
  fontBindings,
  parse,
  preview,
  setting,
  styles,
  TIME_DIGIT_SOURCES,
  WidgetType,
  widgetImages,
  type HandWidget,
  type Raster,
  type RgbaImage,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import {
  CUSTOM_FACE_IDS,
  formatColor,
  formatName,
  SCHEMA_VERSION,
  sourceId,
  sourceOf,
  type Align,
  type Element,
  type Project,
} from './schema.ts';
import { digitsItemOf, turnedTextOf } from './turned-text.ts';

/**
 * The angle Hand `w` holds `picture` at when it is a turned picture as compile builds one: a battery
 * hand whose two angles match, turned about the picture's centre; `undefined` for any other Hand.
 */
function heldAngleOf(w: HandWidget, picture: Raster | undefined): number | undefined {
  const held =
    picture !== undefined &&
    dataSourceName(w.source) === 'Battery' &&
    w.startAngle === w.endAngle &&
    w.startAngle > 0 &&
    w.startAngle < 360 &&
    w.pivotX === Math.trunc(picture.width / 2) &&
    w.pivotY === Math.trunc(picture.height / 2);
  return held ? w.startAngle : undefined;
}

export interface DecompileOptions {
  /** What face.json names as skeleton: the stock id these bytes are, or a .bin path holding them. */
  skeleton: number | string;
  /** Default: the face's own id if it is in 201–250, else 201. */
  faceId?: number;
  /** Default: "face <id>". */
  name?: string;
  /** Which of the face's styles (style0..N) to take. Default 0. */
  style?: number;
}

export interface Decompiled {
  project: Project;
  /** Asset path (relative to `assets/`) → pixels. */
  assets: Map<string, RgbaImage>;
}

const isCustomFaceId = (id: number) => id >= CUSTOM_FACE_IDS.first && id <= CUSTOM_FACE_IDS.last;

/** A whole fps when it gives back the same period (83 ms → 12), else the exact ratio. */
const fpsOf = (periodMs: number): number =>
  Math.round(1000 / Math.round(1000 / periodMs)) === periodMs
    ? Math.round(1000 / periodMs)
    : 1000 / periodMs;

/** A font index past the skeleton's bindings: kept as selector 255 so compile flags it. */
const unboundFont = (binding: number) => ({ selector: 255, size: 1, binding });

const align = (code: number, target: number): Align =>
  target === 0 && code >= 1 && code <= 3
    ? (['left', 'center', 'right'] as const)[code - 1]!
    : { code, target };

const TIME_DIGITS = new Set<number>(TIME_DIGIT_SOURCES);

function isTimeDigit(element: Element): boolean {
  if (element.kind !== 'digit') return false;
  const id = sourceId(element.source);
  return id !== undefined && TIME_DIGITS.has(id);
}

/** `elements` with their hour and minute digits in the layer group `time`, when they sit together. */
function withTimeGroup(elements: Element[]): Element[] {
  const first = elements.findIndex(isTimeDigit);
  const last = elements.findLastIndex(isTimeDigit);
  const together = first >= 0 && last > first && elements.slice(first, last + 1).every(isTimeDigit);
  if (!together) return elements;
  return elements.map((element, i) =>
    i >= first && i <= last ? { ...element, group: 'time' } : element
  );
}

/**
 * Decompile one of a face's styles (the first unless `options.style` says) and its AOD into a project whose elements all reuse the widgets
 * they came from. Images are exported once per raster, named after the first element using them.
 */
export function decompile(bytes: Uint8Array, options: DecompileOptions): Decompiled {
  const face = parse(bytes);
  const faceId = Number(setting(face)?.faceId ?? 0);
  const styleIndex = options.style ?? 0;
  const chosen = styles(face)[styleIndex];
  const aodStyle = aod(face);
  if (!chosen || !aodStyle)
    throw new FormatError(`not a face: it has no ${chosen ? 'aod.bin' : `style${styleIndex}.bin`}`);
  const assets = new Map<string, RgbaImage>();
  const bindings = fontBindings(face);
  const digitsItem = digitsItemOf(face);
  /** A text widget's font_N.bin as a project font: by selector and size, by binding when ambiguous. */
  const textFont = (binding: number) => {
    const b = bindings.get(binding);
    if (!b) return unboundFont(binding);
    const twins = [...bindings.values()].filter(
      (x) => x.selector === b.selector && x.pixelSize === b.pixelSize
    );
    return { selector: b.selector, size: b.pixelSize, ...(twins.length > 1 ? { binding } : {}) };
  };

  const list = (scope: 'style' | 'aod', style: StyleEntry): Element[] => {
    const assetPathOfRaster = new Map<number, string>();
    const exported = (w: Widget, id: string): string[] =>
      widgetImages(w).map((ref, i, all) => {
        let path = assetPathOfRaster.get(ref);
        if (!path) {
          path =
            all.length === 1
              ? `${scope}/${id}.png`
              : `${scope}/${id}/${String(i).padStart(3, '0')}.png`;
          assetPathOfRaster.set(ref, path);
          assets.set(path, decodeRaster(style.images[ref]!));
        }
        return path;
      });
    const formatOf = (w: Widget) => {
      const names = new Set(
        widgetImages(w).map((i) => style.images[i] && formatName(style.images[i].format))
      );
      const [only] = names;
      return names.size === 1 && only ? { format: only } : {};
    };
    const elements = style.widgets.map((w, reuse): Element => {
      const type = WidgetType[w.type] ?? `Type${w.type}`;
      const id = `w${String(reuse).padStart(2, '0')}-${type.toLowerCase()}${'source' in w && w.source ? `-${dataSourceName(w.source).replace(/ /g, '')}` : ''}`;
      switch (w.type) {
        case WidgetType.Static:
          return {
            kind: 'image',
            id,
            reuse,
            x: w.x,
            y: w.y,
            image: exported(w, id)[0]!,
            ...formatOf(w),
            align: align(w.alignCode, w.alignTarget),
            ...(w.interaction ? { interaction: w.interaction } : {}),
            ...(w.source ? { source: sourceOf(w.source) } : {}),
          };
        case WidgetType.Sprite: {
          const images = exported(w, id);
          const digit =
            images.length <= 10 && /Tens|Units|Hundreds|Thousands/.test(dataSourceName(w.source));
          return {
            kind: digit ? 'digit' : 'sprite',
            id,
            reuse,
            source: sourceOf(w.source),
            x: w.x,
            y: w.y,
            images,
            ...formatOf(w),
          };
        }
        case WidgetType.Animation:
          return {
            kind: 'animation',
            id,
            reuse,
            x: w.x,
            y: w.y,
            images: exported(w, id),
            fps: fpsOf(w.periodMs),
            ...formatOf(w),
          };
        case WidgetType.Pair:
          return {
            kind: 'text',
            id,
            reuse,
            source: sourceOf(w.source),
            x: w.x,
            y: w.y,
            width: w.width,
            height: w.height,
            font: textFont(w.font),
            color: formatColor(w.color),
            align: align(w.alignCode, w.alignTarget),
            numberFormat: w.numberFormat,
            ...(w.dictionaryBase === 0xffff ? {} : { dictionary: w.dictionaryBase }),
          };
        case WidgetType.Comp: {
          const turned = turnedTextOf(w, digitsItem);
          if (!turned) return { kind: 'keep', id, reuse, type };
          return {
            kind: 'text',
            id,
            reuse,
            x: w.x,
            y: w.y,
            width: w.width,
            height: w.height,
            font: textFont(w.font),
            color: formatColor(w.color),
            align: align(w.alignCode, w.alignTarget),
            ...turned,
          };
        }
        case WidgetType.Rule:
          return {
            kind: 'rule',
            id,
            reuse,
            source: sourceOf(w.source),
            x: w.x1,
            y: w.y1,
            x2: w.x2,
            y2: w.y2,
            thickness: w.thickness,
            color: formatColor(w.color),
            rounded: w.rounded === 0 || w.rounded === 1 ? w.rounded === 1 : w.rounded,
          };
        case WidgetType.Hand: {
          const rotation = heldAngleOf(w, style.images[w.image]);
          if (rotation === undefined) return { kind: 'keep', id, reuse, type };
          return {
            kind: 'image',
            id,
            reuse,
            x: w.x,
            y: w.y,
            image: exported(w, id)[0]!,
            ...formatOf(w),
            align: align(w.alignCode, w.alignTarget),
            rotation,
          };
        }
        default:
          return { kind: 'keep', id, reuse, type };
      }
    });
    return withTimeGroup(elements);
  };

  const project: Project = {
    format: 'fit3-face',
    version: SCHEMA_VERSION,
    name: options.name ?? `face ${faceId}`,
    faceId: options.faceId ?? (isCustomFaceId(faceId) ? faceId : CUSTOM_FACE_IDS.first),
    skeleton: options.skeleton,
    style: list('style', chosen),
    aod: list('aod', aodStyle),
  };
  const thumb = preview(face)?.frames[styleIndex];
  if (thumb) {
    project.preview = 'preview.png';
    assets.set('preview.png', decodeRaster(thumb));
  }
  return { project, assets };
}
