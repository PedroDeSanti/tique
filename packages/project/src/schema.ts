// The face.json schema (version 1): a semantic face model, compiled onto a stock skeleton.
// Reference and example: ../README.md. Byte-level facts cite research/01-bin-format-spec.md (§n).
import { dataSourceId, ImageFormat, ruleLeavesPanel, sourceName } from '../../format/src/index.ts';
import { runsOf } from './groups.ts';

export const SCHEMA_VERSION = 1;

/** The face ids the band leaves to custom faces, which install beside the stock ones (§11). */
export const CUSTOM_FACE_IDS = { first: 201, last: 250 } as const;

/** Raster encodings (§7.1): RGB565 opaque, RGB565 + 8-bit alpha, or a 256-colour palette. */
const FORMAT_NAMES = ['rgb565', 'rgb565a', 'indexed8'] as const;
export type Format = (typeof FORMAT_NAMES)[number];

/** The raster format each `Format` name encodes to. */
export const FORMAT: Readonly<Record<Format, ImageFormat>> = {
  rgb565: ImageFormat.RGB565,
  rgb565a: ImageFormat.RGB565A,
  indexed8: ImageFormat.Indexed8,
};

/** The `Format` name of a raster format, when face.json can name it. */
export const formatName = (format: ImageFormat): Format | undefined =>
  FORMAT_NAMES.find((name) => FORMAT[name] === format);

/**
 * Where an image or text box is anchored (§8.2). The shorthands are relative to record 0 (a full-panel
 * background), the form PHOSPHOR's Pairs use on the watch: `left` = code 1, `center` = 2, `right` = 3.
 * For text the code also justifies the text in its box. The object form writes the raw words.
 */
export type Align = 'left' | 'center' | 'right' | { code: number; target: number };

/** A live-data source (§9): its id or its `DataSource` name, e.g. `29` or `"Steps"`. */
export type Source = number | string;

interface Base {
  /** Unique within its list; used in messages and asset names. */
  id: string;
  /** Free text for humans and agents: why the element is the way it is. */
  notes?: string;
  /**
   * Write this element over the skeleton's widget at this index (in the skeleton's style0 or AOD
   * table), keeping its record bytes and raster slots: the device-proven edit (§13.1/§13.2). A reused
   * element keeps its image count. Without `reuse`, the element is appended on top (§13.3).
   */
  reuse?: number;
  /**
   * The editor's layer group: elements that share it move and fold together. A group's members are
   * next to each other in their list. The compiler ignores it; the band never sees groups.
   */
  group?: string;
}

interface Placed {
  x: number;
  y: number;
}

interface Pictures {
  /**
   * Encoding for the element's images. Omitted: a reused slot keeps the skeleton raster's format,
   * a new image is `rgb565a` (`rgb565` for an `image`).
   */
  format?: Format;
  /**
   * Pre-blend every image onto the background beneath it (the list's first element, a full-panel
   * image) and make pixels with alpha < 24 fully transparent, then encode as `indexed8`: the
   * opaque-patch recipe proven on the watch for PHOSPHOR's donut and battery.
   */
  matte?: boolean;
  /**
   * The pictures these were resampled from, frame for frame, kept so the next resize starts from
   * them again and loses nothing. The editor writes it; the compiler ignores it.
   */
  originals?: string[];
}

/** A still picture (Static, type 1): a background or a label. */
export interface ImageElement extends Base, Placed, Pictures {
  kind: 'image';
  /** PNG path relative to `assets/`. */
  image: string;
  /** Default: panel coordinates for a new element (code 0, target 0xFFFF). */
  align?: Align;
  /** Static registers a source (low u16) but draws nothing from it. Default 0. */
  source?: Source;
  /** 1 = tappable on a fixed firmware route (§8.3 type 1). Default 0. */
  interaction?: number;
  /**
   * Whole degrees clockwise about the picture's centre. A turned picture compiles to a Hand (type 2)
   * held at that angle (a battery hand whose two angles match, which the firmware never moves), so
   * it takes no source or interaction. Omitted or a whole turn: a Static.
   */
  rotation?: number;
}

/**
 * A digit Sprite (type 3): frame i is drawn when the source's digit is i. Sources are the digit
 * sources (2/3 hour, 10/11 minute, 14/15 second, 19/20 day, 25–28 year…). Up to 10 images; an hour
 * tens digit needs 3.
 */
export interface DigitElement extends Base, Placed, Pictures {
  kind: 'digit';
  source: Source;
  images: string[];
}

/**
 * A value-indexed Sprite (type 3), N images. Index sources pick frame = value (weekday 0 = Monday,
 * month zero-based, AM/PM). Progress sources (steps 29, battery 37, HR 41, kcal 48…) pick
 * frame = floor(value·(N−1)/100) of their percentage, firmware-bucketed (emulator; N = 101 gives
 * frame = battery %).
 */
export interface SpriteElement extends Base, Placed, Pictures {
  kind: 'sprite';
  source: Source;
  images: string[];
}

/** ROM text (Pair, type 5): the number, or dictionary item `dictionary + value`, in a ROM font. */
export interface TextElement extends Base, Placed {
  kind: 'text';
  source: Source;
  width: number;
  height: number;
  /**
   * A ROM font by selector and pixel size: one the skeleton binds (font_N.bin, §4.2), or one of
   * `ROM_FONTS`, which the compiler binds. `binding` picks font_N.bin when several match.
   */
  font: { selector: number; size: number; binding?: number };
  /** `#RRGGBB` or `#AARRGGBB`. */
  color: string;
  align: Align;
  /** 0/1 = %d, 2..8 = zero-padded to that many digits (%02d…%08d). */
  numberFormat: number;
  /** Dictionary base (§4.3). Omitted: numeric. */
  dictionary?: number;
  /**
   * Degrees clockwise about the box's centre. A turned text compiles to a Comp (type 13), which the
   * firmware draws into a canvas and turns; its box sits where a Pair's would.
   * Omitted or a whole turn: an upright Pair.
   */
  rotation?: number;
}

/** A progress line (Rule, type 7): drawn from (x, y) towards (x2, y2) by the source's percentage. */
export interface RuleElement extends Base, Placed {
  kind: 'rule';
  source: Source;
  x2: number;
  y2: number;
  thickness: number;
  color: string;
  /** Round caps. A number is the raw u16 (the firmware tests low byte == 1); decompile keeps odd values. */
  rounded: boolean | number;
}

/** A looping animation (type 4). One per face: several drift apart on the watch. */
export interface AnimationElement extends Base, Placed, Pictures {
  kind: 'animation';
  images: string[];
  /** Frames per second; the record stores round(1000 / fps) ms per frame. */
  fps: number;
}

/**
 * A skeleton widget kept byte for byte (Hand, Arc, Comp, ImageArc, LineBar, …): what the semantic
 * kinds do not model yet. Requires `reuse`.
 */
export interface KeepElement extends Base {
  kind: 'keep';
  reuse: number;
  /** The widget type's name, for readers; checked against the skeleton. */
  type: string;
}

export type Element =
  | ImageElement
  | DigitElement
  | SpriteElement
  | TextElement
  | RuleElement
  | AnimationElement
  | KeepElement;

/** A face project: the contents of face.json. */
export interface Project {
  format: 'fit3-face';
  version: typeof SCHEMA_VERSION;
  name: string;
  /** Custom faces install beside stock ones from 201–250 (§11). */
  faceId: number;
  /**
   * The stock face compiled onto: its catalogue id (resolved from corpus/stock) or a `.bin` path
   * relative to the project folder. 69 ("Bold digital") is proven on the watch.
   */
  skeleton: number | string;
  /** Picker thumbnail, 178×280 or 256×402 PNG relative to `assets/`. Omitted: rendered by the caller. */
  preview?: string;
  notes?: string;
  /** The one selectable style (FitFace's custom template keeps one), in draw order. */
  style: Element[];
  /** The always-on display. Every skeleton AOD widget must be reused; it cannot gain or lose any. */
  aod: Element[];
}

/** A schema problem, with the JSON path it is about. */
export interface ProjectIssue {
  path: string;
  message: string;
}

const KINDS: readonly unknown[] = ['image', 'digit', 'sprite', 'text', 'rule', 'animation', 'keep'];
/** A Sprite or Animation holds 1–255 frames: the pointer table's count is one byte (§10). */
const MAX_FRAMES = 255;
const COLOR = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Source `id` as face.json spells it: by name when it has one. */
export const sourceOf = (id: number): Source => sourceName(id) ?? id;

/** The `assets/` paths of an element's pictures, in frame order: none for text, rules and kept widgets. */
export function picturesOf(element: Element): readonly string[] {
  if (element.kind === 'image') return [element.image];
  return 'images' in element ? element.images : [];
}

/** The pictures `element`'s pictures were resampled from, or its pictures when they are originals. */
export const originalsOf = (element: Element): readonly string[] =>
  ('originals' in element ? element.originals : undefined) ?? picturesOf(element);

/**
 * `element` showing `paths`, frame for frame, resampled from `originals`; it keeps them only while
 * they differ from `paths`, so pictures given without originals are originals of their own.
 */
export function withPicturesOf(
  element: Element,
  paths: readonly string[],
  originals: readonly string[] = paths
): Element {
  const resampled = originals.some((path, i) => path !== paths[i]) ? [...originals] : undefined;
  if (element.kind === 'image')
    return { ...element, image: paths[0] ?? element.image, originals: resampled };
  return 'images' in element ? { ...element, images: [...paths], originals: resampled } : element;
}

/** `degrees` clockwise as the tenths of a degree a Comp keeps, in 0..3599. */
export const turnTenths = (degrees: number | undefined) =>
  ((Math.round((degrees ?? 0) * 10) % 3600) + 3600) % 3600;

/** `degrees` clockwise as the whole degrees a Hand keeps, in 0..359. */
export const turnDegrees = (degrees: number | undefined) =>
  ((Math.round(degrees ?? 0) % 360) + 360) % 360;

/** An element that turns: text compiles to a Comp, a picture to a Hand. */
export type Turnable = TextElement | ImageElement;

/** Whether `e` can turn. */
export const isTurnable = (e: Element): e is Turnable => e.kind === 'text' || e.kind === 'image';

/** Whether `e` turns, and so compiles to a Comp or a Hand rather than a Pair or a Static. */
export const isTurned = (e: Turnable) =>
  e.kind === 'text' ? turnTenths(e.rotation) !== 0 : turnDegrees(e.rotation) !== 0;

/** Resolve a source to its numeric id, or undefined if the name is unknown. */
export function sourceId(s: Source): number | undefined {
  return typeof s === 'number' ? s : dataSourceId(s);
}

/** `#RRGGBB` / `#AARRGGBB` → 0xAARRGGBB. */
export const parseColor = (c: string): number =>
  Number.parseInt(c.length === 7 ? `ff${c.slice(1)}` : c.slice(1), 16) >>> 0;

/** 0xAARRGGBB → `#rrggbb` when opaque, else `#aarrggbb`. */
export const formatColor = (argb: number): string =>
  argb >>> 24 === 0xff
    ? `#${(argb & 0xffffff).toString(16).padStart(6, '0')}`
    : `#${(argb >>> 0).toString(16).padStart(8, '0')}`;

type Json = Record<string, unknown>;
const obj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, lo = -32768, hi = 32767): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

const groupNamed = (e: unknown) =>
  obj(e) && typeof e.group === 'string' && e.group ? e.group : undefined;

/** The first index of each run of a group that already had one earlier in the list. */
function scatteredGroupMembers(elements: readonly unknown[]): number[] {
  const runs = runsOf([...elements.keys()], (i) => groupNamed(elements[i]));
  return runs.flatMap(({ group, items: [first] }, r) =>
    group !== undefined &&
    first !== undefined &&
    runs.slice(0, r).some((run) => run.group === group)
      ? [first]
      : []
  );
}

/**
 * Check a parsed face.json against the schema. Returns every problem found (empty = valid). Checks
 * what the file alone can tell; the compiler checks the rest against the skeleton and the assets.
 */
export function validateProject(json: unknown): ProjectIssue[] {
  const issues: ProjectIssue[] = [];
  const bad = (path: string, message: string) => issues.push({ path, message });
  if (!obj(json)) return [{ path: '$', message: 'face.json must be an object' }];
  const p = json;
  if (p.format !== 'fit3-face') bad('$.format', 'must be "fit3-face"');
  if (p.version !== SCHEMA_VERSION) bad('$.version', `must be ${SCHEMA_VERSION}`);
  if (typeof p.name !== 'string' || !p.name) bad('$.name', 'must be a non-empty string');
  if (!int(p.faceId, CUSTOM_FACE_IDS.first, CUSTOM_FACE_IDS.last))
    bad(
      '$.faceId',
      `must be an integer in ${CUSTOM_FACE_IDS.first}–${CUSTOM_FACE_IDS.last} (custom range, §11)`
    );
  if (!(int(p.skeleton, 1, 255) || (typeof p.skeleton === 'string' && p.skeleton.endsWith('.bin'))))
    bad('$.skeleton', 'must be a stock face id (1–255) or a .bin path');
  if (p.preview !== undefined && typeof p.preview !== 'string') bad('$.preview', 'must be a path');
  if (p.notes !== undefined && typeof p.notes !== 'string') bad('$.notes', 'must be a string');

  for (const list of ['style', 'aod'] as const) {
    const els = p[list];
    if (!Array.isArray(els) || !els.length) {
      bad(`$.${list}`, 'must be a non-empty array of elements');
      continue;
    }
    const ids = new Set<string>();
    let lastReuse = -1;
    let appended = false;
    let animations = 0;
    els.forEach((e: unknown, i) => {
      const at = `$.${list}[${i}]`;
      if (!obj(e)) return bad(at, 'must be an object');
      const need = (k: string, ok: boolean, what: string) => {
        if (!ok) bad(`${at}.${k}`, what);
      };
      if (!KINDS.includes(e.kind)) return bad(`${at}.kind`, `must be one of ${KINDS.join(', ')}`);
      if (typeof e.id === 'string' && e.id && !ids.has(e.id)) ids.add(e.id);
      else bad(`${at}.id`, 'must be a unique string');
      if (e.notes !== undefined) need('notes', typeof e.notes === 'string', 'must be a string');
      if (e.group !== undefined)
        need('group', typeof e.group === 'string' && !!e.group, 'must be a non-empty string');
      if (e.reuse !== undefined || e.kind === 'keep') {
        const r = e.reuse;
        if (!int(r, 0, 0xfffe)) bad(`${at}.reuse`, 'must be a skeleton widget index');
        else if (appended)
          bad(`${at}.reuse`, 'reused elements come before appended ones (draw order)');
        else if (r <= lastReuse)
          bad(`${at}.reuse`, 'reused elements keep the skeleton order (increasing reuse)');
        else lastReuse = r;
      } else {
        appended = true;
        if (list === 'aod') bad(`${at}.reuse`, 'AOD elements must reuse a skeleton AOD widget');
      }
      if (e.kind === 'keep')
        return need('type', typeof e.type === 'string', 'must name the widget type');
      need('x', int(e.x), 'must be an i16');
      need('y', int(e.y), 'must be an i16');
      if (e.format !== undefined)
        need(
          'format',
          FORMAT_NAMES.some((name) => name === e.format),
          `must be one of ${FORMAT_NAMES.join(', ')}`
        );
      if (e.matte !== undefined) need('matte', typeof e.matte === 'boolean', 'must be a boolean');
      if (e.originals !== undefined)
        need(
          'originals',
          Array.isArray(e.originals) &&
            e.originals.length ===
              (e.kind === 'image' ? 1 : Array.isArray(e.images) ? e.images.length : 0) &&
            e.originals.every((s) => typeof s === 'string' && !!s),
          'must be one asset path per picture'
        );
      if (e.kind !== 'animation' && (e.kind !== 'image' || e.source !== undefined)) {
        const s =
          typeof e.source === 'number' || typeof e.source === 'string'
            ? sourceId(e.source)
            : undefined;
        need('source', int(s, 0, 0xffff), 'must be a source id or DataSource name');
      }
      const images = (min: number, max: number) =>
        need(
          'images',
          Array.isArray(e.images) &&
            e.images.length >= min &&
            e.images.length <= max &&
            e.images.every((s) => typeof s === 'string' && !!s),
          `must be ${min}–${max} asset paths`
        );
      const align = (k: string) => {
        const a = e[k];
        need(
          k,
          a === 'left' ||
            a === 'center' ||
            a === 'right' ||
            (obj(a) && int(a.code, 0, 0xffff) && int(a.target, 0, 0xffff)),
          'must be left, center, right or { code, target }'
        );
      };
      const rotation = () => {
        if (e.rotation !== undefined)
          need(
            'rotation',
            typeof e.rotation === 'number' && Number.isFinite(e.rotation),
            'must be degrees clockwise'
          );
      };
      switch (e.kind) {
        case 'image':
          need('image', typeof e.image === 'string' && !!e.image, 'must be an asset path');
          if (e.align !== undefined) align('align');
          if (e.interaction !== undefined)
            need('interaction', int(e.interaction, 0, 0xffffffff), 'must be 0 or 1');
          rotation();
          break;
        case 'digit':
          images(1, 10);
          break;
        case 'sprite':
          images(1, MAX_FRAMES);
          break;
        case 'animation':
          images(1, MAX_FRAMES);
          need(
            'fps',
            typeof e.fps === 'number' &&
              e.fps > 0 &&
              Math.round(1000 / e.fps) >= 1 &&
              Math.round(1000 / e.fps) <= 65535,
            'must give 1–65535 ms per frame'
          );
          if (++animations > 1)
            bad(at, 'one Animation per face: several drift apart on the watch (§8.3)');
          break;
        case 'text':
          need('width', int(e.width), 'must be an i16');
          need('height', int(e.height), 'must be an i16');
          need(
            'font',
            obj(e.font) &&
              int(e.font.selector, 0, 255) &&
              int(e.font.size, 1, 255) &&
              (e.font.binding === undefined || int(e.font.binding, 0, 9)),
            'must be { selector, size, binding? }'
          );
          need(
            'color',
            typeof e.color === 'string' && COLOR.test(e.color),
            'must be #RRGGBB or #AARRGGBB'
          );
          align('align');
          need('numberFormat', int(e.numberFormat, 0, 255), 'must be 0–255 (2..8 zero-pads)');
          if (e.dictionary !== undefined)
            need('dictionary', int(e.dictionary, 0, 0xfffe), 'must be a dictionary index');
          rotation();
          break;
        case 'rule':
          need('x2', int(e.x2), 'must be an i16');
          need('y2', int(e.y2), 'must be an i16');
          need('thickness', int(e.thickness, 1, 255), 'must be 1–255');
          need(
            'color',
            typeof e.color === 'string' && COLOR.test(e.color),
            'must be #RRGGBB or #AARRGGBB'
          );
          need(
            'rounded',
            typeof e.rounded === 'boolean' || int(e.rounded, 0, 0xffff),
            'must be a boolean or a u16'
          );
          if (
            e.reuse === undefined &&
            int(e.y) &&
            int(e.y2) &&
            int(e.thickness, 1, 255) &&
            ruleLeavesPanel(e.y, e.y2, e.thickness)
          )
            bad(`${at}.y`, 'a Rule stroke must stay inside rows 0–401 (boot loop, §8.3)');
          break;
      }
    });
    for (const i of scatteredGroupMembers(els))
      bad(`$.${list}[${i}].group`, 'must follow the other members of its group in the list');
  }
  return issues;
}

/** Thrown by `parseProject` with every schema problem. */
export class ProjectError extends Error {
  constructor(readonly issues: ProjectIssue[]) {
    super(issues.map((i) => `${i.path}: ${i.message}`).join('\n'));
  }
}

function assertProject(json: unknown): asserts json is Project {
  const issues = validateProject(json);
  if (issues.length) throw new ProjectError(issues);
}

/** Parse face.json text into a checked `Project`. Throws `ProjectError` (or a JSON SyntaxError). */
export function parseProject(text: string): Project {
  const json: unknown = JSON.parse(text);
  assertProject(json);
  return json;
}
