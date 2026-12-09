/**
 * The layer list of a style: each widget with its type, data source and the box it was drawn in.
 *
 * @module
 */

import { dataSourceName, WidgetType, type AnimationWidget, type StyleEntry } from '@fit3/format';
import type { Area } from '@fit3/render';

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

/** Sources that are no real data: Static records a source word but draws nothing from it. */
const NO_SOURCE = new Set<number>([0, 0xffff]);

/** The layers of `style` in draw order, boxed by its render's `boxes` and named by `ids`. */
export function layersOf(
  style: StyleEntry,
  boxes: readonly (Area | null)[],
  ids: readonly string[] = []
): Layer[] {
  return style.widgets.map((w, index) => ({
    index,
    type: WidgetType[w.type] ?? `type ${w.type}`,
    source:
      w.type === WidgetType.Static || NO_SOURCE.has(w.source)
        ? undefined
        : dataSourceName(w.source),
    id: ids[index],
    box: boxes[index] ?? null,
    frames: 'frames' in w ? w.frames.length : 'image' in w ? 1 : 0,
  }));
}

/** The width and height of the inclusive `box`. */
export function boxSize(box: Area): { width: number; height: number } {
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
