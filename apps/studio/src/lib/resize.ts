/**
 * Resizing elements: one element, or a group whose members scale with their places inside the
 * group's box. Pictures are resampled into new files, every frame by the same factors, but a time
 * drawn in the dot font is drawn again in dots that fit; text snaps to the nearest font the
 * skeleton binds; a progress line scales its length and thickness. A resize
 * is tried as `bun fit3 build` would compile it, so the band's limits refuse it before anything is
 * written.
 *
 * @module
 */

import { aod, errorMessage, styles, type Face, type RgbaImage, type Widget } from '@fit3/format';
import {
  fontFamily,
  MAX_PNG,
  originalsOf,
  picturesOf,
  sourceId,
  withPicturesOf,
  type Element,
  type TextElement,
} from '@fit3/project';
import { render, type Area } from '@fit3/render';

import { dotDigitStyle, dotLookOfTime, fittedDotLook, type DotLook } from './dot-digits.ts';
import {
  hasSource,
  isPlaced,
  movedElement,
  type ElementList,
  type Offset,
  type Revision,
} from './edit.ts';
import { groupOf, soleIndex } from './groups.ts';
import { boxAround, boxSize } from './layers.ts';
import { stemOf } from './names.ts';
import { decodePng } from './png.ts';
import { tryRevision, type FetchStock, type ReadFile } from './project.ts';
import { fitsIn, looksLikePixelArt, resampled, type Resampling, type Scale } from './resample.ts';
import type { AddableTrial } from './style-trial.ts';
import { textFonts, type BoundFont } from './text-styles.ts';
import { movedStyle, type WidgetStyle } from './widget-style.ts';

/** A resize handle of the selection box, by compass point. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** A handle's place along one axis of a box: its start, its end, or the middle. */
function handleAxis(start: number, end: number, before: boolean, after: boolean) {
  if (before) return start;
  return after ? end + 1 : (start + end + 1) / 2;
}

/** Where `handle` sits on `box`, in panel pixels from the panel's top-left corner. */
export const handlePoint = (box: Area, handle: Handle) => ({
  x: handleAxis(box.x1, box.x2, handle.includes('w'), handle.includes('e')),
  y: handleAxis(box.y1, box.y2, handle.includes('n'), handle.includes('s')),
});

/** A resize of the selection: the box it is drawn in, and the box it is resized to. */
export interface Resize {
  readonly from: Area;
  readonly to: Area;
}

export type TextFont = TextElement['font'];

/** `box` with its top-left corner kept and its size set to `width` × `height`, at least 1 × 1. */
export const sizedBox = (box: Area, width: number, height: number): Area => ({
  x1: box.x1,
  y1: box.y1,
  x2: box.x1 + Math.max(1, width) - 1,
  y2: box.y1 + Math.max(1, height) - 1,
});

/** How a handle drags: keeping a corner's aspect ratio, and scaling from the centre. */
export interface DragModifiers {
  readonly keepAspect: boolean;
  readonly fromCentre: boolean;
}

function resizedStart(
  start: number,
  end: number,
  sizes: { readonly before: number; readonly after: number },
  movesStart: boolean,
  fromCentre: boolean
): number {
  if (fromCentre) return start + Math.round((sizes.before - sizes.after) / 2);
  return movesStart ? end - sizes.after + 1 : start;
}

/**
 * `box` dragged by `handle` over `offset`, as Photoshop's Free Transform does: an edge scales one
 * axis and a corner two, keeping the opposite side or corner, or the centre with `fromCentre`. A
 * corner keeps the box's aspect ratio with `keepAspect`, following the axis dragged the most. The
 * box never turns inside out.
 */
export function draggedBox(
  box: Area,
  handle: Handle,
  { dx, dy }: Offset,
  { keepAspect, fromCentre }: DragModifiers
): Area {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const reach = fromCentre ? 2 : 1;
  const before = boxSize(box);
  const stretch = (moved: number, grows: boolean, shrinks: boolean) =>
    reach * (grows ? moved : shrinks ? -moved : 0);
  const free = {
    width: Math.max(1, before.width + stretch(dx, east, west)),
    height: Math.max(1, before.height + stretch(dy, south, north)),
  };
  const isCorner = (west || east) && (north || south);
  const scale = Math.max(free.width / before.width, free.height / before.height);
  const keepsAspect = keepAspect && isCorner;
  const width = keepsAspect ? scaledLength(before.width, scale) : free.width;
  const height = keepsAspect ? scaledLength(before.height, scale) : free.height;
  const x1 = resizedStart(box.x1, box.x2, { before: before.width, after: width }, west, fromCentre);
  const y1 = resizedStart(
    box.y1,
    box.y2,
    { before: before.height, after: height },
    north,
    fromCentre
  );
  return sizedBox({ x1, y1, x2: x1, y2: y1 }, width, height);
}

function scaleOf({ from, to }: Resize): Scale {
  const before = boxSize(from);
  const after = boxSize(to);
  return { x: after.width / before.width, y: after.height / before.height };
}

export const scaledLength = (length: number, scale: number) =>
  Math.max(1, Math.round(length * scale));

/** Where `value` lands on an axis that `from` moves to `to` and stretches by `scale`. */
const mapped = (value: number, from: number, to: number, scale: number) =>
  to + Math.round((value - from) * scale);

/** The box `box`, inside the selection, lands in once the selection is resized by `resize`. */
export function scaledBox(box: Area, resize: Resize): Area {
  const scale = scaleOf(resize);
  const { width, height } = boxSize(box);
  const corner = {
    x1: mapped(box.x1, resize.from.x1, resize.to.x1, scale.x),
    y1: mapped(box.y1, resize.from.y1, resize.to.y1, scale.y),
    x2: 0,
    y2: 0,
  };
  return sizedBox(corner, scaledLength(width, scale.x), scaledLength(height, scale.y));
}

const CENTRED = 2;
const RIGHT = 3;

/** How far left of its x a box placed by `alignCode` starts when it is `width` wide (§8.2). */
function alignShift(alignCode: number, width: number): number {
  if (alignCode === CENTRED) return Math.trunc(width / 2);
  return alignCode === RIGHT ? width : 0;
}

/** How many pixels off a font of `font`'s own family may be before another family wins. */
const OTHER_FAMILY_PENALTY = 8;

/** The bound font nearest `size` pixels, favouring `font`'s family. */
export function nearestFont(fonts: readonly BoundFont[], font: TextFont, size: number): TextFont {
  const family = fontFamily(font.selector);
  const distance = (other: TextFont) =>
    Math.abs(other.size - size) +
    (fontFamily(other.selector) === family ? 0 : OTHER_FAMILY_PENALTY);
  return fonts
    .map((bound) => bound.font)
    .reduce((best, other) => (distance(other) < distance(best) ? other : best), font);
}

/** The fonts of `fonts` in `family`, smallest first, as a size picker lists them. */
export const familySizes = (fonts: readonly BoundFont[], family: string) =>
  fonts
    .filter((bound) => fontFamily(bound.font.selector) === family)
    .toSorted((a, b) => a.font.size - b.font.size);

/** The font of `family` nearest `size`, which a text switching to that family takes. */
export function fontOfFamily(
  fonts: readonly BoundFont[],
  family: string,
  size: number
): TextFont | undefined {
  const sizes = familySizes(fonts, family);
  return sizes[0] && nearestFont(sizes, sizes[0].font, size);
}

/**
 * The bound font one size up (`step` 1) or down (-1) from `font` in its own family, as a font size
 * button steps; undefined past the family's largest or smallest.
 */
export function steppedFont(
  fonts: readonly BoundFont[],
  font: TextFont,
  step: 1 | -1
): TextFont | undefined {
  const family = fontFamily(font.selector);
  const sizes = fonts
    .map((bound) => bound.font)
    .filter((other) => fontFamily(other.selector) === family && step * (other.size - font.size) > 0)
    .toSorted((a, b) => step * (a.size - b.size));
  return sizes[0];
}

/** Where an element that draws nothing now is placed: the point it is placed at. */
const pointAt = (element: Extract<Element, { x: number }>): Area => ({
  x1: element.x,
  y1: element.y,
  x2: element.x,
  y2: element.y,
});

interface Placement {
  readonly box: Area;
  readonly alignCode: number;
}

const ruleThicknessScale = (rule: Extract<Element, { kind: 'rule' }>, scale: Scale) => {
  if (rule.y === rule.y2) return scale.y;
  return rule.x === rule.x2 ? scale.x : Math.sqrt(scale.x * scale.y);
};

/**
 * `element` placed and sized for `resize` of its selection, its pictures left as they are: a picture
 * or text box keeps its place in the selection, and text takes the bound font nearest its scaled
 * size (the smaller of the two scales, so it still fits its box), its box growing with the font;
 * a progress line scales its ends and thickness.
 */
export function scaledElement(
  element: Element,
  { box, alignCode }: Placement,
  resize: Resize,
  fonts: readonly BoundFont[]
): Element {
  if (!isPlaced(element)) return element;
  const scale = scaleOf(resize);
  const { from, to } = resize;
  if (element.kind === 'rule')
    return {
      ...element,
      x: mapped(element.x, from.x1, to.x1, scale.x),
      y: mapped(element.y, from.y1, to.y1, scale.y),
      x2: mapped(element.x2, from.x1, to.x1, scale.x),
      y2: mapped(element.y2, from.y1, to.y1, scale.y),
      thickness: scaledLength(element.thickness, ruleThicknessScale(element, scale)),
    };
  const target = scaledBox(box, resize);
  const before = boxSize(box);
  const after = boxSize(target);
  const placed = {
    ...element,
    x:
      element.x +
      target.x1 -
      box.x1 +
      alignShift(alignCode, after.width) -
      alignShift(alignCode, before.width),
    y: element.y + target.y1 - box.y1,
  };
  if (placed.kind !== 'text') return placed;
  const font = nearestFont(fonts, placed.font, placed.font.size * Math.min(scale.x, scale.y));
  const grown = font.size / placed.font.size;
  return {
    ...placed,
    width: scaledLength(placed.width, grown),
    height: scaledLength(placed.height, grown),
    font,
  };
}

/**
 * Whether `indices` of `elements` can be resized: one placed element, or one whole group. A lone
 * text cannot: it grows only by whole fonts, which its font size buttons step through.
 */
export function canResize(elements: readonly Element[], indices: readonly number[]): boolean {
  const index = soleIndex(indices);
  const element = index === undefined ? undefined : elements[index];
  if (element) return isPlaced(element) && element.kind !== 'text';
  return groupOf(elements, indices) !== undefined;
}

/** The box the layers at `indices` are drawn in, among the render's `boxes`. */
export const selectionBox = (boxes: readonly (Area | null)[], indices: readonly number[]) =>
  boxAround(indices.map((index) => boxes[index] ?? null));

const styleOf = (face: Face, list: ElementList) => (list === 'aod' ? aod(face) : styles(face)[0]);

/** What a resize needs besides the revision: the selection, its rendered boxes, and the folder. */
export interface ResizeRequest {
  readonly list: ElementList;
  readonly indices: readonly number[];
  readonly boxes: readonly (Area | null)[];
  readonly resize: Resize;
  readonly resampling: Resampling;
  readonly read: ReadFile;
  readonly fetchStock: FetchStock;
}

/** A resize as the compiler sees it: the revision and new pictures it makes, or why the band refuses it. */
export type ResizeTrial =
  | {
      readonly ok: true;
      readonly revision: Revision;
      readonly pictures: ReadonlyMap<string, RgbaImage>;
    }
  | { readonly ok: false; readonly problems: readonly string[] };

const scaledName = (path: string, width: number, height: number) =>
  `${stemOf(path).replaceAll('/', '-')}-${width}x${height}.png`;

async function decodedPictures(paths: readonly string[], read: ReadFile) {
  const pictures = await Promise.all(
    paths.map(async (path) => [path, await decodePng(await read(`assets/${path}`))] as const)
  );
  return new Map(pictures);
}

const scaleFromOriginal = (current: RgbaImage, original: RgbaImage, scale: Scale): Scale => ({
  x: (scale.x * current.width) / original.width,
  y: (scale.y * current.height) / original.height,
});

interface ScaledPicture {
  readonly path: string;
  readonly picture: RgbaImage;
}

/**
 * The paths `element`'s pictures take once resized by `scale`: each original resampled into `made`,
 * which the elements resized together share, or kept where its size does not change.
 */
function scaledPaths(
  element: Element,
  decoded: ReadonlyMap<string, RgbaImage>,
  scale: Scale,
  resampling: Resampling,
  made: Map<string, ScaledPicture>
): string[] {
  const originals = originalsOf(element);
  const original = (path: string | undefined) => {
    const picture = path === undefined ? undefined : decoded.get(path);
    if (!picture) throw new Error(`${element.id}: picture ${path} was not read`);
    return picture;
  };
  const toOriginal = scaleFromOriginal(
    original(picturesOf(element)[0]),
    original(originals[0]),
    scale
  );
  const images = originals.map(original);
  const pixelArt = looksLikePixelArt(images, toOriginal);
  const mode = resampling === 'auto' ? (pixelArt ? 'sharp' : 'smooth') : resampling;
  return originals.map((path, i) => {
    const image = images[i] ?? original(path);
    const width = scaledLength(image.width, toOriginal.x);
    const height = scaledLength(image.height, toOriginal.y);
    if (width === image.width && height === image.height) return path;
    const key = `${path}@${width}x${height}`;
    const scaled = made.get(key) ?? {
      path: scaledName(path, width, height),
      picture: resampled(image, width, height, mode),
    };
    made.set(key, scaled);
    return scaled.path;
  });
}

const tooBigProblem = ([path, picture]: readonly [string, RgbaImage]) =>
  `${path} would be ${picture.width}×${picture.height}, larger than the ${MAX_PNG.width}×${MAX_PNG.height} a picture can be`;

/** An element resized with the selection: where it is in its list, and where it is drawn. */
interface Member {
  readonly index: number;
  readonly element: Element;
  readonly placement: Placement;
}

/** `element`, at `index`, compiled to `widget` and drawn in `box`, as a member of a resize. */
function memberAt(
  index: number,
  element: Element,
  widget: Widget | undefined,
  box: Area | null | undefined
): Member[] {
  if (!isPlaced(element)) return [];
  const alignCode = widget && 'alignCode' in widget ? widget.alignCode : 0;
  return [{ index, element, placement: { box: box ?? pointAt(element), alignCode } }];
}

/** The members resized, by index, and the new pictures they show, by path. */
interface Resized {
  readonly elements: ReadonlyMap<number, Element>;
  readonly pictures: ReadonlyMap<string, RgbaImage>;
}

const sameSource = (a: Element, b: Element) =>
  hasSource(a) && hasSource(b) && sourceId(a.source) === sourceId(b.source);

/** The time digits of `members` drawn again in `look`'s dots, on the widest grid that fits in `to`. */
function redrawnDots(members: readonly Member[], look: DotLook, to: Area): Resized {
  const fitted = dotDigitStyle(fittedDotLook(look, boxSize(to)));
  const [first] = fitted.elements;
  const corner = first && isPlaced(first) ? first : { x: to.x1, y: to.y1 };
  const drawn = movedStyle(fitted, { dx: to.x1 - corner.x, dy: to.y1 - corner.y }).elements;
  const elements = members.map(({ index, element }): [number, Element] => {
    const digit = drawn.find((other) => sameSource(other, element));
    if (!digit || !isPlaced(digit) || !isPlaced(element)) return [index, element];
    const moved = movedElement(element, { dx: digit.x - element.x, dy: digit.y - element.y });
    return [index, withPicturesOf(moved, picturesOf(digit))];
  });
  return { elements: new Map(elements), pictures: fitted.pictures };
}

/**
 * `members` resized by `resize`, their pictures resampled from `decoded`; a time drawn in the dot
 * font is drawn again instead, so its dots stay even at any size.
 */
function resizedMembers(
  members: readonly Member[],
  decoded: ReadonlyMap<string, RgbaImage>,
  resize: Resize,
  resampling: Resampling,
  fonts: readonly BoundFont[]
): Resized {
  const look = dotLookOfTime(members.map(({ element }) => element));
  if (look) return redrawnDots(members, look, resize.to);
  const scale = scaleOf(resize);
  const made = new Map<string, ScaledPicture>();
  const elements = new Map(
    members.map(({ index, element, placement }) => {
      const placed = scaledElement(element, placement, resize, fonts);
      if (picturesOf(element).length === 0) return [index, placed];
      const shown = scaledPaths(element, decoded, scale, resampling, made);
      return [index, withPicturesOf(placed, shown, originalsOf(element))];
    })
  );
  const pictures = new Map([...made.values()].map(({ path, picture }) => [path, picture]));
  return { elements, pictures };
}

/**
 * `style`, compiled onto the face of `trial`, resized by `resize` into a style of its own: its
 * elements show only the pictures it holds, the resampled or redrawn ones where their size changed.
 */
export function resizedStyle(style: WidgetStyle, trial: AddableTrial, resize: Resize): WidgetStyle {
  const widgets = styles(trial.face)[0]?.widgets ?? [];
  const { boxes } = render(trial.face);
  const members = trial.added.flatMap((at, i) => {
    const element = style.elements[i];
    return element ? memberAt(i, element, widgets[at], boxes[at]) : [];
  });
  const resized = resizedMembers(members, style.pictures, resize, 'auto', textFonts(trial.face));
  const elements = style.elements.map((element, i) => {
    const shown = resized.elements.get(i) ?? element;
    return withPicturesOf(shown, picturesOf(shown));
  });
  const all = new Map([...style.pictures, ...resized.pictures]);
  const pictures = elements.flatMap(picturesOf).flatMap((path): [string, RgbaImage][] => {
    const picture = all.get(path);
    return picture ? [[path, picture]] : [];
  });
  return { ...style, elements, pictures: new Map(pictures) };
}

/**
 * `revision` with the elements at `indices` of `list` resized by `resize`, compiled as the folder
 * would be with the new pictures; or why the band would refuse it. Nothing is written.
 */
export async function tryResize(revision: Revision, request: ResizeRequest): Promise<ResizeTrial> {
  const { list, resize, read } = request;
  const elements = revision.project[list];
  const widgets = styleOf(revision.face, list)?.widgets ?? [];
  const members = request.indices.flatMap((index) => {
    const element = elements[index];
    return element ? memberAt(index, element, widgets[index], request.boxes[index]) : [];
  });
  try {
    const paths = members.flatMap(({ element }) => [
      ...originalsOf(element),
      ...picturesOf(element).slice(0, 1),
    ]);
    const decoded = await decodedPictures([...new Set(paths)], read);
    const resized = resizedMembers(
      members,
      decoded,
      resize,
      request.resampling,
      textFonts(revision.face)
    );
    const oversized = [...resized.pictures].filter(([, picture]) => !fitsIn(picture, MAX_PNG));
    if (oversized.length > 0) return { ok: false, problems: oversized.map(tooBigProblem) };
    const project = {
      ...revision.project,
      [list]: elements.map((element, index) => resized.elements.get(index) ?? element),
    };
    const trial = await tryRevision(read, request.fetchStock, project, resized.pictures);
    return trial.ok ? { ...trial, pictures: resized.pictures } : trial;
  } catch (e) {
    return { ok: false, problems: [errorMessage(e)] };
  }
}
