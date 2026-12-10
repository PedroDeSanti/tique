/**
 * Editing a project in place: moving its elements, with the compiled face on screen moved the same
 * way so the preview follows at once, before the folder recompiles it.
 *
 * @module
 */

import { aod, styles, WidgetType, type Face, type Widget } from '@fit3/format';
import type { Element, Project } from '@fit3/project';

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
}

/** The list the preview shows: the AOD's while it shows the always-on display. */
export const shownList = (aodShown: boolean): ElementList => (aodShown ? 'aod' : 'style');

/** Whether an element has a place to move: all but the skeleton widgets kept byte for byte. */
export const isPlaced = (element: Element): element is Exclude<Element, { kind: 'keep' }> =>
  element.kind !== 'keep';

function movedElement(element: Element, { dx, dy }: Offset): Element {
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

/** `face` with the widget at `index` of `list`'s style moved by `offset`. */
export function movedFace(face: Face, list: ElementList, index: number, offset: Offset): Face {
  const style = list === 'aod' ? aod(face) : styles(face)[0];
  const widget = style?.widgets[index];
  if (!style || !widget) return face;
  const restyled = { ...style, widgets: style.widgets.with(index, movedWidget(widget, offset)) };
  return { ...face, entries: face.entries.map((entry) => (entry === style ? restyled : entry)) };
}

/** `revision` with the element at `index` of `list` moved by `offset`, in the project and face. */
export function moved(
  revision: Revision,
  list: ElementList,
  index: number,
  offset: Offset
): Revision {
  const element = revision.project[list][index];
  if (!element || !isPlaced(element)) return revision;
  return {
    project: {
      ...revision.project,
      [list]: revision.project[list].with(index, movedElement(element, offset)),
    },
    face: movedFace(revision.face, list, index, offset),
  };
}

/** The same project, compared by content: a recompile of the one on screen parses equal. */
export const sameProject = (a: Project | undefined, b: Project | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);
