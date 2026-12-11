// Compile-time picture optimization, after flattening: the band gets the fewest bytes that still
// draw exactly the pixels the layers draw. The pixels every frame of a changing picture shares move
// into the background under it, every picture is trimmed to the part it covers, and every raster
// takes the cheapest of RGB565, RGB565 + alpha and Indexed8 that draws it the same (see pixels.ts).
// face.json and the editor's uncut face keep every picture whole.
import {
  DataSource,
  ImageFormat,
  WidgetType,
  widgetImages,
  type AnimationWidget,
  type SpriteWidget,
  type StaticWidget,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { mix } from '../../render/src/index.ts';
import { alignedAgainst, boxOf, intersection, isStill, union, type Box } from './flatten.ts';
import {
  cheapest,
  coveredBox,
  cropped,
  nothing,
  pixelsOf,
  rasterBytes,
  type Pixels,
} from './pixels.ts';

const OPAQUE = 255;

/** Sources that always have a value, so a Sprite showing one always draws one of its frames. */
const CLOCK = new Set<number>([
  DataSource.Hour,
  DataSource.HourTens,
  DataSource.HourUnits,
  DataSource.AmPm,
  DataSource.Minute,
  DataSource.MinuteTens,
  DataSource.MinuteUnits,
  DataSource.Second,
  DataSource.SecondTens,
  DataSource.SecondUnits,
  DataSource.Weekday,
  DataSource.Day,
  DataSource.DayTens,
  DataSource.DayUnits,
  DataSource.Month,
  DataSource.MonthTens,
  DataSource.MonthUnits,
  DataSource.Year,
  DataSource.YearThousands,
  DataSource.YearHundreds,
  DataSource.YearTens,
  DataSource.YearUnits,
]);

/** A widget drawn unrotated from its own x, y, so its pictures move with it (§8.3). */
type Movable = StaticWidget | SpriteWidget | AnimationWidget;

const movable = (w: Widget): w is Movable =>
  w.type === WidgetType.Sprite || w.type === WidgetType.Animation || isStill(w);

/** Animations always show a frame, as do Sprites of the time and date; others may show none. */
const alwaysDrawn = (w: Movable): w is SpriteWidget | AnimationWidget =>
  w.type === WidgetType.Animation || (w.type === WidgetType.Sprite && CLOCK.has(w.source));

/** Widgets whose pictures are blitted unrotated, so only their drawn pixels count, not their bytes. */
const blits = (w: Widget) =>
  w.type === WidgetType.Static || w.type === WidgetType.Sprite || w.type === WidgetType.Animation;

/** The panel box a movable widget's largest picture covers. */
function extentOf(style: StyleEntry, w: Movable): Box {
  if (w.type === WidgetType.Static) return boxOf(style, w);
  const rasters = w.frames.map((f) => style.images[f]!);
  return {
    x1: w.x,
    y1: w.y,
    x2: w.x + Math.max(...rasters.map((r) => r.width)) - 1,
    y2: w.y + Math.max(...rasters.map((r) => r.height)) - 1,
  };
}

const contains = (b: Box, x: number, y: number) => x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2;

/** Widgets that draw a common raster, directly or through one another, and the rasters they draw. */
interface Group {
  readonly members: readonly number[];
  readonly rasters: readonly number[];
}

/** The groups of `style`'s widgets that draw pictures, lowest first. */
function groupsOf(style: StyleEntry): Group[] {
  const root = style.widgets.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i]!;
    return i;
  };
  const firstUser = new Map<number, number>();
  style.widgets.forEach((w, i) => {
    for (const r of widgetImages(w)) {
      const first = firstUser.get(r);
      if (first === undefined) firstUser.set(r, i);
      else root[find(i)] = find(first);
    }
  });
  const members = new Map<number, number[]>();
  style.widgets.forEach((w, i) => {
    if (widgetImages(w).length === 0) return;
    const group = find(i);
    members.set(group, [...(members.get(group) ?? []), i]);
  });
  return [...members.values()].map((m) => ({
    members: m,
    rasters: [...new Set(m.flatMap((i) => widgetImages(style.widgets[i]!)))],
  }));
}

type Pictures = ReadonlyMap<number, Pixels>;

/** `pictures` trimmed to the union of their covered boxes, and that box's corner in them. */
interface Trimmed {
  readonly dx: number;
  readonly dy: number;
  readonly pictures: Pictures;
}

function trimmed(pictures: Pictures): Trimmed | undefined {
  const box = union([...pictures.values()].flatMap((p) => coveredBox(p) ?? []));
  if (!box) return undefined;
  const part = (p: Pixels) =>
    intersection(box, { x1: 0, y1: 0, x2: p.width - 1, y2: p.height - 1 });
  return {
    dx: box.x1,
    dy: box.y1,
    pictures: new Map(
      [...pictures].map(([r, p]) => {
        const kept = part(p);
        return [r, kept ? cropped(p, kept) : nothing()];
      })
    ),
  };
}

/** The raster `pictures`' raster `r` becomes: Indexed8 with partial alpha only where it was so. */
const encoded = (style: StyleEntry, r: number, p: Pixels) =>
  cheapest(p, style.images[r]!.format === ImageFormat.Indexed8);

/** Picture memory `group` holds with `pictures` as its rasters, each at its cheapest (`pictureMemory`). */
function memoryOf(style: StyleEntry, group: Group, pictures: Pictures): number {
  const bytes = new Map([...pictures].map(([r, p]) => [r, rasterBytes(encoded(style, r, p))]));
  return group.members.reduce(
    (sum, i) => sum + Math.max(...widgetImages(style.widgets[i]!).map((r) => bytes.get(r)!)),
    0
  );
}

/** The background picture with pixels moved into it, and the frames with those pixels uncovered. */
interface Baked {
  /** The background's raster. */
  readonly raster: number;
  readonly background: Pixels;
  readonly pictures: Pictures;
}

/**
 * The pixels every picture of `group` draws alike, moved into the background: the still picture at
 * widget 0. A pixel moves only where, for every widget of the group, it lands on an opaque pixel of
 * the background with nothing drawn between them, so the background takes what the widget leaves
 * there (its colour, or its colour mixed over the background as the firmware blends it) and the
 * widget draws nothing there instead. Only for widgets that always draw a frame (see `alwaysDrawn`),
 * since a moved pixel stays on the panel when its widget draws none.
 */
function bakedIntoBackground(
  style: StyleEntry,
  group: Group,
  pictures: Pictures
): Baked | undefined {
  const base = style.widgets[0];
  if (!base || !isStill(base) || group.members.includes(0)) return undefined;
  if (style.widgets.some((w, i) => i > 0 && widgetImages(w).includes(base.image))) return undefined;
  const widgets = group.members.map((i) => style.widgets[i]!).filter(movable);
  const drawers = widgets.filter(alwaysDrawn);
  if (drawers.length !== group.members.length) return undefined;
  const between = group.members.map((i) => style.widgets.slice(1, i));
  if (!between.every((ws) => ws.every(movable))) return undefined;
  const covered = between.map((ws) => ws.filter(movable).map((w) => extentOf(style, w)));
  const under = boxOf(style, base);
  const background = pixelsOf(style.images[base.image]!);
  const frames = [...pictures.values()];
  const width = Math.min(...frames.map((f) => f.width));
  const height = Math.min(...frames.map((f) => f.height));
  const moved: [number, number][] = [];
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      const at = (f: Pixels) => v * f.width + u;
      const [first] = frames;
      const alpha = first!.alpha[at(first!)]!;
      const color = first!.color[at(first!)]!;
      if (alpha === 0) continue;
      if (!frames.every((f) => f.alpha[at(f)] === alpha && f.color[at(f)] === color)) continue;
      const spots = drawers.map((w, k) => ({ x: w.x + u, y: w.y + v, k }));
      const landing = spots.map(({ x, y, k }) => {
        const free = contains(under, x, y) && !covered[k]!.some((b) => contains(b, x, y));
        const i = (y - under.y1) * background.width + (x - under.x1);
        return free && background.alpha[i] === OPAQUE ? i : undefined;
      });
      if (landing.includes(undefined)) continue;
      for (const i of landing.flatMap((spot) => spot ?? [])) {
        background.color[i] = alpha === OPAQUE ? color : mix(color, background.color[i]!, alpha);
      }
      moved.push([u, v]);
    }
  }
  if (moved.length === 0) return undefined;
  const uncovered = new Map(
    [...pictures].map(([r, p]) => {
      const alpha = p.alpha.slice();
      for (const [u, v] of moved) alpha[v * p.width + u] = 0;
      return [r, { ...p, alpha }];
    })
  );
  return { raster: base.image, background, pictures: uncovered };
}

const backgroundBytes = (style: StyleEntry, { raster, background }: Baked) =>
  rasterBytes(encoded(style, raster, background));

/**
 * Reshape the pictures of `group` when every widget of it is movable and nothing aligns against
 * one: move the pixels its frames share into the background when that holds less, then trim every
 * picture to the union of the parts they cover and move the widgets by the trimmed corner, since
 * the firmware draws every frame of a widget from the one corner (§8.3).
 */
function reshape(style: StyleEntry, group: Group): void {
  const widgets = group.members.map((i) => style.widgets[i]!);
  const movables = widgets.filter(movable);
  if (movables.length !== widgets.length || alignedAgainst(style, widgets)) return;
  const pictures = new Map(group.rasters.map((r) => [r, pixelsOf(style.images[r]!)]));
  const plain = trimmed(pictures);
  if (!plain) return;
  const baked = bakedIntoBackground(style, group, pictures);
  const bakedTrim = baked && trimmed(baked.pictures);
  const bakes =
    baked !== undefined &&
    bakedTrim !== undefined &&
    memoryOf(style, group, bakedTrim.pictures) + backgroundBytes(style, baked) <
      memoryOf(style, group, plain.pictures) +
        backgroundBytes(style, { ...baked, background: pixelsOf(style.images[baked.raster]!) });
  const chosen = bakes ? bakedTrim : plain;
  const resized = group.rasters.some((r) => {
    const before = pictures.get(r)!;
    const after = chosen.pictures.get(r)!;
    return before.width !== after.width || before.height !== after.height;
  });
  if (!bakes && !resized && chosen.dx === 0 && chosen.dy === 0) return;
  if (bakes) style.images[baked.raster] = encoded(style, baked.raster, baked.background);
  for (const [r, p] of chosen.pictures) style.images[r] = encoded(style, r, p);
  for (const w of movables) {
    w.x += chosen.dx;
    w.y += chosen.dy;
  }
}

/** Give every raster drawn only by blitting widgets the cheapest raster that draws it the same. */
function cheapestFormats(style: StyleEntry): void {
  style.images.forEach((raster, r) => {
    const users = style.widgets.filter((w) => widgetImages(w).includes(r));
    if (users.length === 0 || !users.every(blits)) return;
    const best = encoded(style, r, pixelsOf(raster));
    if (rasterBytes(best) < rasterBytes(raster)) style.images[r] = best;
  });
}

/**
 * Squeeze the pictures of `style` losslessly once it is flattened: reshape each group of widgets
 * sharing rasters, lowest first (see `reshape`), then give every raster its cheapest format. Hands,
 * arcs and bars and the rasters they share are left as they are: they rotate or tile their
 * pictures, which reads stored colours an uncovered pixel hides from a plain blit.
 */
export function optimizePictures(style: StyleEntry): void {
  for (const group of groupsOf(style)) reshape(style, group);
  cheapestFormats(style);
}
