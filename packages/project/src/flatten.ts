// Compile-time flattening: pictures that never change, drawn one over another, become one picture,
// so the band holds the pixels it shows once instead of every hidden layer. face.json keeps its
// layers; only the .bin is flattened, and it draws pixel for pixel what the layers draw.
import {
  ImageFormat,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  removeWidget,
  WidgetType,
  widgetImages,
  type Raster,
  type StaticWidget,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { lvImage, mix } from '../../render/src/index.ts';

/** Align codes that place a box against another one's width (§8.2), so its place hangs on that box. */
const CENTRED = 2;
const RIGHT = 3;
const OPAQUE = 255;
/** Bytes the watch adds to every widget's picture in its memory count (see `pictureMemory`). */
const WIDGET_OVERHEAD = 64;
const TRAILER_BYTES = 4;

/** Inclusive panel rectangle. */
interface Box {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

const PANEL: Box = { x1: 0, y1: 0, x2: PANEL_WIDTH - 1, y2: PANEL_HEIGHT - 1 };

/**
 * A Static whose pixels hang on nothing but its picture: placed in panel coordinates, not tappable,
 * registering no source. Every other widget (digits, sprites, animations, text, rules, arcs, hands,
 * kept skeleton types) changes with time or data, or is left alone because it might.
 */
const isStill = (w: Widget): w is StaticWidget =>
  w.type === WidgetType.Static &&
  w.interaction === 0 &&
  w.source === 0 &&
  w.alignCode !== CENTRED &&
  w.alignCode !== RIGHT;

const intersection = (a: Box, b: Box): Box | undefined => {
  const box = {
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
    x2: Math.min(a.x2, b.x2),
    y2: Math.min(a.y2, b.y2),
  };
  return box.x1 <= box.x2 && box.y1 <= box.y2 ? box : undefined;
};

const union = (boxes: readonly Box[]): Box | undefined =>
  boxes.length === 0
    ? undefined
    : {
        x1: Math.min(...boxes.map((b) => b.x1)),
        y1: Math.min(...boxes.map((b) => b.y1)),
        x2: Math.max(...boxes.map((b) => b.x2)),
        y2: Math.max(...boxes.map((b) => b.y2)),
      };

const pictureOf = (style: StyleEntry, w: StaticWidget): Raster => {
  const raster = style.images[w.image];
  if (!raster) throw new Error(`${style.path} has no image ${w.image}`);
  return raster;
};

const boxOf = (style: StyleEntry, w: StaticWidget): Box => {
  const { width, height } = pictureOf(style, w);
  return { x1: w.x, y1: w.y, x2: w.x + width - 1, y2: w.y + height - 1 };
};

const rasterBytes = (r: Raster) => r.data.length + r.trailer.length;

/**
 * The runs of still Statics that can become one picture, as widget indices in draw order: each
 * starts at a still Static and takes the appended still Statics drawn right after it. A skeleton
 * widget can only start a run, since a reused widget cannot be dropped, only given new pixels.
 */
function stillRuns(style: StyleEntry, firstAppended: number): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  style.widgets.forEach((w, i) => {
    const continues = isStill(w) && i >= firstAppended && run.length > 0;
    if (continues) run.push(i);
    else {
      if (run.length > 1) runs.push(run);
      run = isStill(w) ? [i] : [];
    }
  });
  if (run.length > 1) runs.push(run);
  return runs;
}

/** A composite being built: an RGB565 colour and the coverage the firmware blends it with, per pixel. */
interface Composite {
  readonly box: Box;
  readonly color: Uint16Array;
  readonly alpha: Uint8Array;
}

/**
 * The pixels `members` draw in `box`, one over another, as the firmware blends them (lv map_normal:
 * coverage 0 leaves what is under, 255 replaces it, anything else mixes over it). Over the black
 * panel (`overBlack`) every pixel ends opaque. Over pixels that change, the result is exact only
 * where at most one see-through layer is left on top of nothing opaque: two see-through layers
 * mixed together cannot be one layer mixed once, so such a run gives `undefined` and stays layered.
 */
function composite(
  style: StyleEntry,
  members: readonly StaticWidget[],
  box: Box,
  overBlack: boolean
): Composite | undefined {
  const width = box.x2 - box.x1 + 1;
  const height = box.y2 - box.y1 + 1;
  const color = new Uint16Array(width * height);
  const alpha = new Uint8Array(width * height).fill(overBlack ? OPAQUE : 0);
  for (const member of members) {
    const image = lvImage(pictureOf(style, member));
    const drawn = intersection(boxOf(style, member), box);
    if (!drawn) continue;
    for (let y = drawn.y1; y <= drawn.y2; y++) {
      for (let x = drawn.x1; x <= drawn.x2; x++) {
        const from = (y - member.y) * image.w + (x - member.x);
        const to = (y - box.y1) * width + (x - box.x1);
        const coverage = image.alpha[from]!;
        if (coverage === 0) continue;
        const under = alpha[to]!;
        if (coverage === OPAQUE || under === 0) {
          color[to] = image.color[from]!;
          alpha[to] = coverage;
        } else if (under === OPAQUE) color[to] = mix(image.color[from]!, color[to]!, coverage);
        else return undefined;
      }
    }
  }
  return { box, color, alpha };
}

/** `composite` as a raster: RGB565 when every pixel is opaque, RGB565 + alpha otherwise (§7.1). */
function rasterOf({ box, color, alpha }: Composite): Raster {
  const opaque = alpha.every((a) => a === OPAQUE);
  const stride = opaque ? 2 : 3;
  const data = new Uint8Array(color.length * stride);
  color.forEach((c, i) => {
    const shown = alpha[i] === 0 ? 0 : c;
    data[i * stride] = shown & 0xff;
    data[i * stride + 1] = shown >> 8;
    if (!opaque) data[i * stride + 2] = alpha[i]!;
  });
  return {
    width: box.x2 - box.x1 + 1,
    height: box.y2 - box.y1 + 1,
    format: opaque ? ImageFormat.RGB565 : ImageFormat.RGB565A,
    reserved: 0,
    data,
    trailer: new Uint8Array(TRAILER_BYTES),
  };
}

/** Whether a widget other than `self` aligns against (`alignTarget`) any of `targets`. */
const alignedAgainst = (style: StyleEntry, targets: readonly Widget[], self?: Widget) =>
  style.widgets.some(
    (w) =>
      w !== self &&
      'alignTarget' in w &&
      w.alignCode !== 0xffff &&
      targets.some((t) => t.globalIndex === w.alignTarget)
  );

const sameBox = (a: Box, b: Box) =>
  a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

/**
 * Flatten run `run` of `style` into its first widget when that is safe and saves picture memory:
 * the first widget gets the composite of the run, cut to the panel, and the rest are dropped.
 * Left layered when the first widget's raster is shared with a widget outside the run, a dropped
 * widget is an alignment target, the first one is a target and its box would move, the pixels
 * cannot be one layer (see `composite`), or one picture would not hold less memory.
 */
function flattenRun(style: StyleEntry, run: readonly number[]): void {
  const members = run.flatMap((i) => {
    const w = style.widgets[i];
    return w && isStill(w) ? [w] : [];
  });
  const [kept, ...dropped] = members;
  if (!kept || dropped.length === 0) return;
  const inRun = new Set<Widget>(members);
  const outside = style.widgets.filter((w) => !inRun.has(w));
  if (outside.some((w) => widgetImages(w).includes(kept.image))) return;
  if (alignedAgainst(style, dropped)) return;
  const shown = members.flatMap((w) => intersection(boxOf(style, w), PANEL) ?? []);
  const box = union(shown);
  if (!box) return;
  if (!sameBox(box, boxOf(style, kept)) && alignedAgainst(style, [kept], kept)) return;
  const pixels = composite(style, members, box, run[0] === 0);
  if (!pixels) return;
  const flat = rasterOf(pixels);
  const layered = members.reduce(
    (sum, w) => sum + rasterBytes(pictureOf(style, w)) + WIDGET_OVERHEAD,
    0
  );
  if (rasterBytes(flat) + WIDGET_OVERHEAD >= layered) return;
  style.images[kept.image] = flat;
  kept.x = box.x1;
  kept.y = box.y1;
  for (const i of run.slice(1).toReversed()) removeWidget(style, i);
}

/**
 * Flatten the still pictures of `style` (see `isStill`) that no changing widget comes between: the
 * ones under every changing widget become the background, opaque over the black panel; the ones in
 * a run between changing widgets become one picture over the union of their boxes, cut to the
 * panel. Only runs holding an appended widget (index `firstAppended` on) are touched, so a face
 * decompiled from a stock face compiles back byte for byte, and only when the band then holds less.
 */
export function flattenStills(style: StyleEntry, firstAppended: number): void {
  for (const run of stillRuns(style, firstAppended).toReversed()) flattenRun(style, run);
}
