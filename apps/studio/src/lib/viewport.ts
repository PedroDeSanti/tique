/**
 * The math of a zoomable, pannable viewport, free of the DOM so that it is tested without a
 * browser. Content of a fixed size sits on a stage at `scale` screen pixels per content pixel,
 * its top-left corner at (`x`, `y`) on the stage; insets mark the stage's edges that panels cover.
 *
 * @module
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Where the content is on the stage and how large. */
export interface Viewport {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** The fields of a `WheelEvent` the viewport reads. */
export interface WheelInput {
  readonly deltaX: number;
  readonly deltaY: number;
  /** 0 for pixels, 1 for lines, 2 for pages, as `WheelEvent.deltaMode`. */
  readonly deltaMode: number;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/** What a wheel event asks: move the content by screen pixels, or zoom by a factor. */
export type WheelIntent =
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'zoom'; readonly factor: number };

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 16;

/** How much of the content, in screen pixels, a pan always leaves on the stage. */
export const MIN_VISIBLE = 48;

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

const WHEEL_LINE_PIXELS = 16;
const LINE_MODE = 1;
const PAGE_MODE = 2;
const TRACKPAD_MAX_DELTA = 50;
const TRACKPAD_ZOOM_RATE = 0.01;
const WHEEL_ZOOM_RATE = 0.0025;

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The part of the stage the insets leave free. */
function openArea(stage: Size, insets: Insets): Size & Point {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, stage.width - insets.left - insets.right),
    height: Math.max(1, stage.height - insets.top - insets.bottom),
  };
}

/** The content at `scale`, centred in the open part of the stage. */
export function centredAt(scale: number, stage: Size, content: Size, insets: Insets): Viewport {
  const open = openArea(stage, insets);
  const clamped = clampScale(scale);
  return {
    scale: clamped,
    x: open.x + (open.width - content.width * clamped) / 2,
    y: open.y + (open.height - content.height * clamped) / 2,
  };
}

/** The largest scale at which the content fits the open part of the stage, centred there. */
export function fitViewport(stage: Size, content: Size, insets: Insets = NO_INSETS): Viewport {
  const open = openArea(stage, insets);
  const scale = Math.min(open.width / content.width, open.height / content.height);
  return centredAt(scale, stage, content, insets);
}

/** `view` zoomed to `scale` with the content point under the stage point `at` kept there. */
export function zoomAt(view: Viewport, at: Point, scale: number): Viewport {
  const clamped = clampScale(scale);
  const ratio = clamped / view.scale;
  return { scale: clamped, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

export function panBy(view: Viewport, dx: number, dy: number): Viewport {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** `view` moved the least so that {@link MIN_VISIBLE} pixels of the content stay on the stage. */
export function keepOnStage(view: Viewport, stage: Size, content: Size): Viewport {
  const width = content.width * view.scale;
  const height = content.height * view.scale;
  const visibleX = Math.min(MIN_VISIBLE, width);
  const visibleY = Math.min(MIN_VISIBLE, height);
  return {
    scale: view.scale,
    x: clamp(view.x, visibleX - width, stage.width - visibleX),
    y: clamp(view.y, visibleY - height, stage.height - visibleY),
  };
}

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

/**
 * The view of a pinch that began on `start` with the fingers at `from`, now at `to`: scaled by how
 * far the fingers spread, with the content point under their first midpoint under their midpoint.
 */
export function pinchViewport(
  start: Viewport,
  from: readonly [Point, Point],
  to: readonly [Point, Point]
): Viewport {
  const scale = clampScale((start.scale * distance(...to)) / distance(...from));
  const before = midpoint(...from);
  const after = midpoint(...to);
  const contentX = (before.x - start.x) / start.scale;
  const contentY = (before.y - start.y) / start.scale;
  return { scale, x: after.x - contentX * scale, y: after.y - contentY * scale };
}

function wheelPixels(delta: number, mode: number, page: number): number {
  if (mode === LINE_MODE) return delta * WHEEL_LINE_PIXELS;
  return mode === PAGE_MODE ? delta * page : delta;
}

/**
 * What a wheel event asks. Ctrl or Cmd with the wheel, which is also how browsers report a
 * trackpad pinch, zooms by `exp(-deltaY × rate)`, faster for the small deltas of a trackpad.
 * Otherwise it pans against the scroll, sideways while Shift is held.
 */
export function wheelIntent(input: WheelInput, stage: Size): WheelIntent {
  const deltaX = wheelPixels(input.deltaX, input.deltaMode, stage.width);
  const deltaY = wheelPixels(input.deltaY, input.deltaMode, stage.height);
  if (input.ctrlKey || input.metaKey) {
    const trackpad = input.deltaMode === 0 && Math.abs(input.deltaY) < TRACKPAD_MAX_DELTA;
    const rate = trackpad ? TRACKPAD_ZOOM_RATE : WHEEL_ZOOM_RATE;
    return { kind: 'zoom', factor: Math.exp(-deltaY * rate) };
  }
  return input.shiftKey
    ? { kind: 'pan', dx: -(deltaX + deltaY), dy: 0 }
    : { kind: 'pan', dx: -deltaX, dy: -deltaY };
}

/** The stage point on which the open area is centred. */
export function openCentre(stage: Size, insets: Insets): Point {
  const open = openArea(stage, insets);
  return { x: open.x + open.width / 2, y: open.y + open.height / 2 };
}

/** The zoom from which a zoom settles on a whole number of device pixels per content pixel. */
export const CRISP_MIN_SCALE = 6;

/**
 * `scale` on a screen of `ratio` device pixels per CSS pixel, rounded from
 * {@link CRISP_MIN_SCALE} to a whole number of device pixels per content pixel, so that every
 * content pixel is drawn the same width and a pixel grid falls exactly on their edges.
 */
export function crispScale(scale: number, ratio: number): number {
  return scale >= CRISP_MIN_SCALE ? Math.round(scale * ratio) / ratio : scale;
}

/** `view` with its corner on a device pixel. */
export function onDevicePixels(view: Viewport, ratio: number): Viewport {
  const onDevicePixel = (cssPixels: number) => Math.round(cssPixels * ratio) / ratio;
  return { scale: view.scale, x: onDevicePixel(view.x), y: onDevicePixel(view.y) };
}
