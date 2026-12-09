/**
 * The layer list of a style: each widget with its type, data source and bounds on the panel.
 *
 * @module
 */

import {
  dataSourceName,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  WidgetType,
  type Raster,
  type StyleEntry,
  type Widget,
} from '@fit3/format';

/** A rectangle in panel pixels. */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One widget of the style. */
export interface Layer {
  /** Its index in the style's widget table: the draw order. */
  readonly index: number;
  /** `Static`, `Sprite`, `Pair`… */
  readonly type: string;
  /** The data source's name, or `undefined` when the widget reads none. */
  readonly source: string | undefined;
  /** The project element's id, when the face came from a project. */
  readonly id: string | undefined;
  readonly bounds: Bounds | undefined;
  /** Frames (Sprite, Animation) or images it shows. */
  readonly frames: number;
}

const PANEL: Bounds = { x: 0, y: 0, width: PANEL_WIDTH, height: PANEL_HEIGHT };

/** Sources that are no real data: Static records a source word but draws nothing from it. */
const NO_SOURCE = new Set<number>([0, 0xffff]);

/**
 * Where `place` puts a box of width `bw` aligned by `code` against `target`, as `@fit3/render`
 * places Static, Hand and Pair records (2 = top-middle, 3 = top-right, else as is).
 */
function place(code: number, target: Bounds, x: number, y: number, bw: number): [number, number] {
  if (code === 3) return [target.x + target.width - bw + x, target.y + y];
  if (code === 2)
    return [target.x + Math.trunc(target.width / 2) - Math.trunc(bw / 2) + x, target.y + y];
  return [x, y];
}

function largest(images: readonly (Raster | undefined)[]): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const r of images) {
    width = Math.max(width, r?.width ?? 0);
    height = Math.max(height, r?.height ?? 0);
  }
  return { width, height };
}

/** The layers of `style`, in draw order; `ids` names them after a project's elements. */
export function layersOf(style: StyleEntry, ids: readonly string[] = []): Layer[] {
  const bounds: (Bounds | undefined)[] = [];
  const img = (i: number) => style.images[i];
  const boxOf = (w: Widget): Bounds | undefined => {
    switch (w.type) {
      case WidgetType.Static:
      case WidgetType.Hand: {
        const r = img(w.image);
        if (!r) return undefined;
        const [x, y] = place(w.alignCode, bounds[w.alignTarget] ?? PANEL, w.x, w.y, r.width);
        return { x, y, width: r.width, height: r.height };
      }
      case WidgetType.Sprite:
      case WidgetType.Animation: {
        const { width, height } = largest(w.frames.map(img));
        return { x: w.x, y: w.y, width, height };
      }
      case WidgetType.Pair:
      case WidgetType.Comp: {
        const [x, y] = place(w.alignCode, bounds[w.alignTarget] ?? PANEL, w.x, w.y, w.width);
        return { x, y, width: w.width, height: w.height };
      }
      case WidgetType.Arc:
      case WidgetType.ImageArc:
      case WidgetType.LineBar:
        return { x: w.x, y: w.y, width: w.width, height: w.height };
      case WidgetType.Rule: {
        const pad = Math.ceil(w.thickness / 2);
        const x = Math.min(w.x1, w.x2) - pad;
        const y = Math.min(w.y1, w.y2) - pad;
        return {
          x,
          y,
          width: Math.abs(w.x2 - w.x1) + 2 * pad,
          height: Math.abs(w.y2 - w.y1) + 2 * pad,
        };
      }
      default:
        return undefined;
    }
  };
  return style.widgets.map((w, index) => {
    const box = boxOf(w);
    bounds[index] = box;
    const frames = 'frames' in w ? w.frames.length : 'image' in w ? 1 : 0;
    return {
      index,
      type: WidgetType[w.type] ?? `type ${w.type}`,
      source:
        w.type === WidgetType.Static || NO_SOURCE.has(w.source)
          ? undefined
          : dataSourceName(w.source),
      id: ids[index],
      bounds: box,
      frames,
    };
  });
}

/** The animation rate of `style`: its first Animation's frames per second, else `undefined`. */
export function animationFps(style: StyleEntry | undefined): number | undefined {
  const a = style?.widgets.find((w) => w.type === WidgetType.Animation);
  return a && a.type === WidgetType.Animation && a.periodMs > 0 ? 1000 / a.periodMs : undefined;
}

/** The frame count of `style`'s longest Animation, 0 when it has none. */
export function animationFrames(style: StyleEntry | undefined): number {
  let n = 0;
  for (const w of style?.widgets ?? [])
    if (w.type === WidgetType.Animation) n = Math.max(n, w.frames.length);
  return n;
}
