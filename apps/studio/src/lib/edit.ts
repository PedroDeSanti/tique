/**
 * Editing a project in place: moving, removing and adding elements, and changing their data sources
 * and pictures. A move or a removal changes the compiled face on screen too, so the preview follows
 * at once; the other edits show once the folder recompiles.
 *
 * @module
 */

import { aod, styles, WidgetType, type Face, type RgbaImage, type Widget } from '@fit3/format';
import {
  isTurned,
  OPAQUE,
  sourceOf,
  withPicturesOf,
  type Element,
  type Format,
  type Project,
  type TextElement,
} from '@fit3/project';

import { claimName, stemOf } from './names.ts';

/** The project's two element lists: style 0 and the always-on display. */
export type ElementList = 'style' | 'aod';

/** A move, in panel pixels. */
export interface Offset {
  readonly dx: number;
  readonly dy: number;
}

/** A state of the face being edited: the project and its face, compiled or moved to match. */
export interface Revision {
  readonly project: Project;
  readonly face: Face;
  /** The project has edits the face shows only once the folder recompiles. */
  readonly faceBehind?: boolean;
}

/** The list the preview shows: the AOD's while it shows the always-on display. */
export const shownList = (aodShown: boolean): ElementList => (aodShown ? 'aod' : 'style');

/** Whether an element has a place to move: all but the skeleton widgets kept byte for byte. */
export const isPlaced = (element: Element): element is Exclude<Element, { kind: 'keep' }> =>
  element.kind !== 'keep';

/** `element` moved by `dx` and `dy`, when it has a place to move. */
export function movedElement(element: Element, { dx, dy }: Offset): Element {
  if (!isPlaced(element)) return element;
  const placed = { ...element, x: element.x + dx, y: element.y + dy };
  return placed.kind === 'rule' ? { ...placed, x2: placed.x2 + dx, y2: placed.y2 + dy } : placed;
}

function movedWidget(widget: Widget, { dx, dy }: Offset): Widget {
  if (widget.type === WidgetType.Rule)
    return {
      ...widget,
      x1: widget.x1 + dx,
      y1: widget.y1 + dy,
      x2: widget.x2 + dx,
      y2: widget.y2 + dy,
    };
  return 'x' in widget ? { ...widget, x: widget.x + dx, y: widget.y + dy } : widget;
}

const styleOf = (face: Face, list: ElementList) => (list === 'aod' ? aod(face) : styles(face)[0]);

/** `face` with the widgets of `list`'s style replaced by what `change` makes of them. */
function rewidgeted(
  face: Face,
  list: ElementList,
  change: (widgets: readonly Widget[]) => Widget[]
): Face {
  const style = styleOf(face, list);
  if (!style) return face;
  const restyled = { ...style, widgets: change(style.widgets) };
  return { ...face, entries: face.entries.map((entry) => (entry === style ? restyled : entry)) };
}

/** `face` with the widgets at `indices` of `list`'s style moved by `offset`. */
function movedFace(
  face: Face,
  list: ElementList,
  indices: readonly number[],
  offset: Offset
): Face {
  const widgets = styleOf(face, list)?.widgets ?? [];
  if (!indices.some((index) => index in widgets)) return face;
  return rewidgeted(face, list, (all) =>
    all.map((widget, index) => (indices.includes(index) ? movedWidget(widget, offset) : widget))
  );
}

/** Those of `indices` whose elements have a place to move. */
const movableIn = (elements: readonly Element[], indices: readonly number[]) =>
  indices.filter((index) => {
    const element = elements[index];
    return element !== undefined && isPlaced(element);
  });

/**
 * `revision` with the elements at `indices` of `list` moved by `offset`, in the project and face,
 * as one revision.
 */
export function moved(
  revision: Revision,
  list: ElementList,
  indices: readonly number[],
  offset: Offset
): Revision {
  const elements = revision.project[list];
  const movable = movableIn(elements, indices);
  if (movable.length === 0) return revision;
  return {
    project: {
      ...revision.project,
      [list]: elements.map((element, index) =>
        movable.includes(index) ? movedElement(element, offset) : element
      ),
    },
    face: movedFace(revision.face, list, movable, offset),
  };
}

/** `items` with the ones at `block`, in their order, taken out and put back from index `place` of the rest. */
export function withBlockAt<T>(items: readonly T[], block: readonly number[], place: number): T[] {
  const moving = items.filter((_, index) => block.includes(index));
  const rest = items.filter((_, index) => !block.includes(index));
  return [...rest.slice(0, place), ...moving, ...rest.slice(place)];
}

/**
 * `revision` with the elements at `block` of `list` drawn from index `place` of the others, in the
 * project and in the face, as one revision; a face still catching up keeps its order until it does.
 */
export function reordered(
  revision: Revision,
  list: ElementList,
  block: readonly number[],
  place: number
): Revision {
  if (block[0] === place) return revision;
  const project = {
    ...revision.project,
    [list]: withBlockAt(revision.project[list], block, place),
  };
  if (revision.faceBehind) return { ...revision, project };
  const face = rewidgeted(revision.face, list, (widgets) => withBlockAt(widgets, block, place));
  return { project, face };
}

/** The same project, compared by content: a recompile of the one on screen parses equal. */
export const sameProject = (a: Project | undefined, b: Project | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** `revision` without the style elements at `indices`; the AOD keeps every skeleton widget. */
export function removed(revision: Revision, indices: readonly number[]): Revision {
  const { style } = revision.project;
  if (!indices.some((index) => index in style)) return revision;
  const kept = (_: unknown, index: number) => !indices.includes(index);
  return {
    project: { ...revision.project, style: style.filter(kept) },
    face: rewidgeted(revision.face, 'style', (widgets) => widgets.filter(kept)),
  };
}

/**
 * `revision` with the project's element at `index` of `list` replaced by what `change` makes of it;
 * the face catches up when the folder recompiles.
 */
function changed(
  revision: Revision,
  list: ElementList,
  index: number,
  change: (element: Element) => Element
): Revision {
  const element = revision.project[list][index];
  if (!element) return revision;
  const elements = revision.project[list].with(index, change(element));
  return { ...revision, project: { ...revision.project, [list]: elements }, faceBehind: true };
}

/** The elements that draw what a data source says: digits, sprites, text and rules. */
export type SourcedElement = Extract<Element, { kind: 'digit' | 'sprite' | 'text' | 'rule' }>;

export const hasSource = (element: Element): element is SourcedElement =>
  element.kind !== 'image' && 'source' in element;

/** `revision` with the element at `index` of `list` drawing from data source `source`. */
export const withSource = (revision: Revision, list: ElementList, index: number, source: number) =>
  changed(revision, list, index, (element) =>
    hasSource(element) ? { ...element, source: sourceOf(source) } : element
  );

/** `revision` with the text element at `index` of `list` in `font`. */
export const withFont = (
  revision: Revision,
  list: ElementList,
  index: number,
  font: TextElement['font']
) =>
  changed(revision, list, index, (element) =>
    element.kind === 'text' ? { ...element, font } : element
  );

/** `revision` with the text or rule at `index` of `list` drawn in `color`. */
export const withColour = (revision: Revision, list: ElementList, index: number, color: string) =>
  changed(revision, list, index, (element) =>
    element.kind === 'text' || element.kind === 'rule' ? { ...element, color } : element
  );

/**
 * `revision` with the text at `index` of `list` turned `degrees` clockwise (0: upright). A text that
 * starts or stops turning becomes another widget type (a Comp, not a Pair), so it leaves the
 * skeleton widget it reused and is appended instead.
 */
export const withRotation = (
  revision: Revision,
  list: ElementList,
  index: number,
  degrees: number
) =>
  changed(revision, list, index, (element) => {
    if (element.kind !== 'text') return element;
    const { rotation: _old, reuse, ...rest } = element;
    const turned: TextElement = { ...rest, ...(degrees ? { rotation: degrees } : {}) };
    return isTurned(turned) === isTurned(element) && reuse !== undefined
      ? { ...turned, reuse }
      : turned;
  });

/** `revision` with the element at `index` of `list` showing `paths`, as originals of their own. */
export const withPictures = (
  revision: Revision,
  list: ElementList,
  index: number,
  paths: readonly [string, ...string[]]
) => changed(revision, list, index, (element) => withPicturesOf(element, paths));

const CHANNELS = 4;
const ALPHA = 3;

const isOpaque = ({ data }: RgbaImage) =>
  data.every((value, at) => at % CHANNELS !== ALPHA || value === OPAQUE);

/**
 * A picture added to a face keeps its transparency, and one with no see-through pixel, such as a
 * photo, drops the alpha byte it would not use: a third less picture memory.
 */
const addedPictureFormat = (picture: RgbaImage): Format =>
  isOpaque(picture) ? 'rgb565' : 'rgb565a';

/**
 * `revision` with `picture`, stored as `path`, drawn on top of the style, at the panel's top-left
 * corner, as a new element named after it; the face catches up on recompile.
 */
export function withPicture(revision: Revision, path: string, picture: RgbaImage): Revision {
  const { style } = revision.project;
  const ids = new Set(style.map((element) => element.id.toLowerCase()));
  const element: Element = {
    kind: 'image',
    id: claimName(ids, stemOf(path)),
    x: 0,
    y: 0,
    image: path,
    format: addedPictureFormat(picture),
  };
  return {
    ...revision,
    project: { ...revision.project, style: [...style, element] },
    faceBehind: true,
  };
}
