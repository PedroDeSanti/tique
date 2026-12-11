/**
 * Resizing elements: one element, or a group whose members scale with their places inside the
 * group's box. Pictures are resampled into new files, every frame by the same factors; text snaps
 * to the nearest font the skeleton binds; a progress line scales its length and thickness. A resize
 * is tried as `bun fit3 build` would compile it, so the band's limits refuse it before anything is
 * written.
 *
 * @module
 */

import {
  aod,
  errorMessage,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  styles,
  type Face,
  type RgbaImage,
} from '@fit3/format';
import { picturesOf, type Element, type TextElement } from '@fit3/project';
import type { Area } from '@fit3/render';

import { isPlaced, type ElementList, type Offset, type Revision } from './edit.ts';
import { groupOf, soleIndex } from './groups.ts';
import { boxAround, boxSize } from './layers.ts';
import { stemOf } from './names.ts';
import { decodePng, encodePng } from './png.ts';
import { loadProject, ProjectLoadError, type FetchStock, type ReadFile } from './project.ts';
import { looksLikePixelArt, resampled, type Resampling } from './resample.ts';
import { boundFonts, type BoundFont } from './text-styles.ts';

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

/** How much a resize stretches each axis. */
export interface Scale {
  readonly x: number;
  readonly y: number;
}

export type TextFont = TextElement['font'];

/** `box` with its top-left corner kept and its size set to `width` × `height`, at least 1 × 1. */
export const sizedBox = (box: Area, width: number, height: number): Area => ({
  x1: box.x1,
  y1: box.y1,
  x2: box.x1 + Math.max(1, width) - 1,
  y2: box.y1 + Math.max(1, height) - 1,
});

/** The keys held while a handle is dragged: Shift frees a corner's aspect ratio, Alt scales from the centre. */
export interface DragModifiers {
  readonly keepAspect: boolean;
  readonly fromCentre: boolean;
}

/** Where a side lands on an axis once a box of `before` pixels there is `after` pixels. */
function startOf(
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
  const x1 = startOf(box.x1, box.x2, { before: before.width, after: width }, west, fromCentre);
  const y1 = startOf(box.y1, box.y2, { before: before.height, after: height }, north, fromCentre);
  return sizedBox({ x1, y1, x2: x1, y2: y1 }, width, height);
}

/** `box` moved by `offset`. */
export const shiftedBox = (box: Area, { dx, dy }: Offset): Area => ({
  x1: box.x1 + dx,
  y1: box.y1 + dy,
  x2: box.x2 + dx,
  y2: box.y2 + dy,
});

/** How much `resize` stretches each axis. */
export function scaleOf({ from, to }: Resize): Scale {
  const before = boxSize(from);
  const after = boxSize(to);
  return { x: after.width / before.width, y: after.height / before.height };
}

/** `length` scaled by `scale`, in whole pixels, at least 1. */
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

/** The bound font nearest `size` pixels, the same family first on a tie. */
export function nearestFont(fonts: readonly BoundFont[], font: TextFont, size: number): TextFont {
  const distance = (other: TextFont) =>
    Math.abs(other.size - size) + (other.selector === font.selector ? 0 : 0.5);
  return fonts
    .map((bound) => bound.font)
    .reduce((best, other) => (distance(other) < distance(best) ? other : best), font);
}

/** Where an element is drawn: the box it was rendered in, and how its record aligns. */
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
 * size (the smaller of the two scales, so it still fits its box); a progress line scales its ends
 * and thickness.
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
  const size = placed.font.size * Math.min(scale.x, scale.y);
  return { ...placed, ...after, font: nearestFont(fonts, placed.font, size) };
}

/** Whether `indices` of `elements` can be resized: one placed element, or one whole group. */
export function canResize(elements: readonly Element[], indices: readonly number[]): boolean {
  const index = soleIndex(indices);
  const element = index === undefined ? undefined : elements[index];
  if (element) return isPlaced(element);
  return groupOf(elements, indices) !== undefined;
}

/** The box the layers at `indices` are drawn in, among the render's `boxes`. */
export const selectionBox = (boxes: readonly (Area | null)[], indices: readonly number[]) =>
  boxAround(indices.map((index) => boxes[index] ?? null));

/** `revision` with the text element at `index` of `list` in `font`; the face catches up on recompile. */
export function withFont(
  revision: Revision,
  list: ElementList,
  index: number,
  font: TextFont
): Revision {
  const element = revision.project[list][index];
  if (element?.kind !== 'text') return revision;
  const elements = revision.project[list].with(index, { ...element, font });
  return { ...revision, project: { ...revision.project, [list]: elements }, faceBehind: true };
}

const styleOf = (face: Face, list: ElementList) => (list === 'aod' ? aod(face) : styles(face)[0]);

/** What a resize needs besides the revision: the selection, its rendered boxes, and the folder. */
export interface ResizeRequest {
  readonly list: ElementList;
  readonly indices: readonly number[];
  readonly boxes: readonly (Area | null)[];
  readonly resize: Resize;
  /** How to resample the pictures; by default sharp for what looks like pixel art. */
  readonly resampling: Resampling | undefined;
  readonly read: ReadFile;
  readonly fetchStock: FetchStock;
}

/** A resize the compiler took: the revision it makes, and the new pictures it names. */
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

/** The pictures `element`'s pictures were resampled from, or its pictures when they are originals. */
export const originalsOf = (element: Element): readonly string[] =>
  ('originals' in element ? element.originals : undefined) ?? picturesOf(element);

/**
 * How much an element's originals scale to once its pictures, already `current`'s size against
 * `original`, are resized by `scale`.
 */
const scaleFromOriginal = (current: RgbaImage, original: RgbaImage, scale: Scale): Scale => ({
  x: (scale.x * current.width) / original.width,
  y: (scale.y * current.height) / original.height,
});

/** A picture resampled from an original: the file it is written to, and its pixels. */
interface ScaledPicture {
  readonly path: string;
  readonly picture: RgbaImage;
}

/**
 * `element` showing `paths`, resampled from `originals`; it keeps them only while its pictures
 * differ, so a resize back to 100% shows the originals themselves.
 */
function withScaledPictures(
  element: Element,
  paths: readonly string[],
  originals: readonly string[]
): Element {
  const kept = paths.every((path, i) => path === originals[i]) ? undefined : [...originals];
  if (element.kind === 'image')
    return { ...element, image: paths[0] ?? element.image, originals: kept };
  return 'images' in element ? { ...element, images: [...paths], originals: kept } : element;
}

/**
 * The paths `element`'s pictures take once resized by `scale`: each of its originals resampled to
 * its scaled size into `made` (shared by the elements resized together), or the original itself
 * where that size is the original's.
 */
function scaledPaths(
  element: Element,
  decoded: ReadonlyMap<string, RgbaImage>,
  scale: Scale,
  resampling: Resampling | undefined,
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
  const mode = resampling ?? (looksLikePixelArt(images, toOriginal) ? 'sharp' : 'smooth');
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

/** `element` with each picture path renamed by `rename`. */
export function renamedPictures(element: Element, rename: (path: string) => string): Element {
  if (element.kind === 'image') return { ...element, image: rename(element.image) };
  return 'images' in element ? { ...element, images: element.images.map(rename) } : element;
}

const tooBig = ({ width, height }: RgbaImage) => width > PANEL_WIDTH || height > PANEL_HEIGHT;

const tooBigProblem = ({ path, picture }: ScaledPicture) =>
  `${path} would be ${picture.width}×${picture.height}, larger than the ${PANEL_WIDTH}×${PANEL_HEIGHT} panel`;

/** `read` with `project` as face.json and `pictures` among the assets, as encoded PNGs. */
async function readingAlso(
  read: ReadFile,
  project: Revision['project'],
  pictures: ReadonlyMap<string, RgbaImage>
): Promise<ReadFile> {
  const files = new Map<string, Uint8Array<ArrayBuffer>>([
    ['face.json', new TextEncoder().encode(JSON.stringify(project))],
  ]);
  await Promise.all(
    [...pictures].map(async ([path, picture]) =>
      files.set(`assets/${path}`, await encodePng(picture))
    )
  );
  return (path) => {
    const file = files.get(path);
    return file ? Promise.resolve(file) : read(path);
  };
}

/**
 * `revision` with the elements at `indices` of `list` resized by `resize`, compiled as the folder
 * would be with the new pictures; or why the band would refuse it. Nothing is written.
 */
export async function tryResize(revision: Revision, request: ResizeRequest): Promise<ResizeTrial> {
  const { list, resize, read } = request;
  const elements = revision.project[list];
  const widgets = styleOf(revision.face, list)?.widgets ?? [];
  const fonts = boundFonts(revision.face);
  const members = request.indices.flatMap((index) => {
    const element = elements[index];
    const box = request.boxes[index];
    const widget = widgets[index];
    if (!element || !box) return [];
    const alignCode = widget && 'alignCode' in widget ? widget.alignCode : 0;
    return [{ index, element, placement: { box, alignCode } }];
  });
  try {
    const paths = members.flatMap(({ element }) => [
      ...originalsOf(element),
      ...picturesOf(element).slice(0, 1),
    ]);
    const decoded = await decodedPictures([...new Set(paths)], read);
    const scale = scaleOf(resize);
    const made = new Map<string, ScaledPicture>();
    const resized = new Map(
      members.map(({ index, element, placement }) => {
        const placed = scaledElement(element, placement, resize, fonts);
        if (picturesOf(element).length === 0) return [index, placed];
        const shown = scaledPaths(element, decoded, scale, request.resampling, made);
        return [index, withScaledPictures(placed, shown, originalsOf(element))];
      })
    );
    const oversized = [...made.values()].filter(({ picture }) => tooBig(picture));
    if (oversized.length > 0) return { ok: false, problems: oversized.map(tooBigProblem) };
    const project = {
      ...revision.project,
      [list]: elements.map((element, index) => resized.get(index) ?? element),
    };
    const pictures = new Map([...made.values()].map(({ path, picture }) => [path, picture]));
    const compiled = await loadProject(
      await readingAlso(read, project, pictures),
      request.fetchStock
    );
    return { ok: true, revision: { project, face: compiled.face }, pictures };
  } catch (e) {
    return { ok: false, problems: e instanceof ProjectLoadError ? e.problems : [errorMessage(e)] };
  }
}

const PANEL_CHANNELS = 4;

const differsAt = (a: Uint8ClampedArray, b: Uint8ClampedArray, at: number) =>
  a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2];

const sourceOf = (offset: number, length: number, sourceLength: number) =>
  Math.floor(((offset + 0.5) * sourceLength) / length);

const isOnPanel = (x: number, y: number) => x >= 0 && y >= 0 && x < PANEL_WIDTH && y < PANEL_HEIGHT;

/**
 * A cheap preview of `resize` on the panel's RGBA pixels: `shown` is the face, `without` the face
 * drawn without the selection, and the selection is the pixels where they differ, stretched from
 * `resize.from` to `resize.to` by nearest neighbour over `without`.
 */
export function transformedPixels(
  shown: Uint8ClampedArray,
  without: Uint8ClampedArray,
  { from, to }: Resize
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(without);
  const before = boxSize(from);
  const after = boxSize(to);
  for (let y = Math.max(0, to.y1); y <= Math.min(PANEL_HEIGHT - 1, to.y2); y++) {
    const sourceY = from.y1 + sourceOf(y - to.y1, after.height, before.height);
    for (let x = Math.max(0, to.x1); x <= Math.min(PANEL_WIDTH - 1, to.x2); x++) {
      const sourceX = from.x1 + sourceOf(x - to.x1, after.width, before.width);
      const at = (sourceY * PANEL_WIDTH + sourceX) * PANEL_CHANNELS;
      if (isOnPanel(sourceX, sourceY) && differsAt(shown, without, at))
        out.set(shown.subarray(at, at + PANEL_CHANNELS), (y * PANEL_WIDTH + x) * PANEL_CHANNELS);
    }
  }
  return out;
}
