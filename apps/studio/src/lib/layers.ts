/**
 * The layer list of a style: each widget with its type, data source and the box it was drawn in.
 *
 * @module
 */

import {
  dataSourceName,
  WidgetType,
  type AnimationWidget,
  type StyleEntry,
  type Widget,
} from '@fit3/format';
import type { Area } from '@fit3/render';

import type { Size } from './viewport.ts';

export interface Layer {
  /** Its index in the style's widget table: the draw order. */
  readonly index: number;
  /** `Static`, `Sprite`, `Pair`… */
  readonly type: string;
  /** The data source's name, or `undefined` when the widget reads none. */
  readonly source: string | undefined;
  /** The project element's id, when the face came from a project. */
  readonly id: string | undefined;
  /** The box `render` drew it in; `null` for a Rule, a missing image or a type it does not draw. */
  readonly box: Area | null;
  /** Frames (Sprite, Animation) or images it shows. */
  readonly frames: number;
}

const UNBOUND_SOURCE_WORDS = new Set<number>([0, 0xffff]);

const readsData = (w: Widget) =>
  w.type !== WidgetType.Static && !UNBOUND_SOURCE_WORDS.has(w.source);

/** The layers of `style` in draw order, boxed by its render's `boxes` and named by `ids`. */
export function layersOf(
  style: StyleEntry,
  boxes: readonly (Area | null)[],
  ids: readonly string[] = []
): Layer[] {
  return style.widgets.map((w, index) => ({
    index,
    type: WidgetType[w.type] ?? `type ${w.type}`,
    source: readsData(w) ? dataSourceName(w.source) : undefined,
    id: ids[index],
    box: boxes[index] ?? null,
    frames: 'frames' in w ? w.frames.length : 'image' in w ? 1 : 0,
  }));
}

/** The width and height of the inclusive `box`. */
export function boxSize(box: Area): Size {
  return { width: box.x2 - box.x1 + 1, height: box.y2 - box.y1 + 1 };
}

/** The Animations of `style` that play: those with frames and a period. */
export function playingAnimations(style: StyleEntry | undefined): AnimationWidget[] {
  return (style?.widgets ?? []).filter(
    (w): w is AnimationWidget =>
      w.type === WidgetType.Animation && w.frames.length > 0 && w.periodMs > 0
  );
}

/** The playing Animation with the most frames, which the transport counts and steps by. */
export function leadAnimation(style: StyleEntry | undefined): AnimationWidget | undefined {
  return playingAnimations(style).reduce<AnimationWidget | undefined>(
    (lead, w) => (lead && lead.frames.length >= w.frames.length ? lead : w),
    undefined
  );
}

const contains = (box: Area, { x, y }: { x: number; y: number }) =>
  x >= box.x1 && x <= box.x2 && y >= box.y1 && y <= box.y2;

/** The topmost layer whose box holds `point`, among those `shown` keeps. */
export function layerAt(
  boxes: readonly (Area | null)[],
  point: { x: number; y: number },
  shown: (index: number) => boolean
): number | undefined {
  const index = boxes.findLastIndex((box, i) => box !== null && shown(i) && contains(box, point));
  return index < 0 ? undefined : index;
}

/** The smallest box holding every one of `boxes`, or `null` when none is drawn. */
export function boxAround(boxes: readonly (Area | null)[]): Area | null {
  return boxes.reduce<Area | null>(
    (around, box) =>
      box && around
        ? {
            x1: Math.min(around.x1, box.x1),
            y1: Math.min(around.y1, box.y1),
            x2: Math.max(around.x2, box.x2),
            y2: Math.max(around.y2, box.y2),
          }
        : (box ?? around),
    null
  );
}

/**
 * Whether pressing `point` over layer `hit` keeps the `selected` layers selected: it is one of
 * them, or it is drawn below them inside the box around them, like the background between digits.
 */
export function keepsSelection(
  boxes: readonly (Area | null)[],
  selected: readonly number[],
  hit: number,
  point: { x: number; y: number }
): boolean {
  if (selected.includes(hit)) return true;
  const around = boxAround(selected.map((index) => boxes[index] ?? null));
  const drawnBelow = selected.some((index) => index > hit);
  return drawnBelow && around !== null && contains(around, point);
}
