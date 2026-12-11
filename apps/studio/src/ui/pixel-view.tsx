import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area, RenderResult } from '@fit3/render';
import { useLayoutEffect, useMemo, useRef } from 'react';

import { PANEL_CORNER, PANEL_ORIGIN } from '@/lib/device';
import { GRID_LINE_COLOURS, gridShade, showsGridAt } from '@/lib/pixel-grid';
import { handlePoint, HANDLES } from '@/lib/resize';
import type { Viewport } from '@/lib/viewport';

import { useViewer } from './viewer';

const OUTLINE_COLOUR = 'rgb(56 189 248 / 0.5)';
const SELECTION_COLOUR = 'rgb(56 189 248)';
const ACTIVE_AREA_COLOUR = 'rgb(250 204 21 / 0.7)';
const ACTIVE_AREA_DASH = [4, 3];

/** The shade of a pixel that carries no grid line: hidden by the corner mask or off the panel. */
const NO_LINE = 255;

/** What the pixel view draws beside the face itself. */
interface Marks {
  readonly shades: Uint8Array | undefined;
  readonly activeArea: boolean;
  readonly outline: Area | null;
  readonly selection: Area | null;
  readonly handles: Area | null;
}

const lineWidth = (ratio: number) => Math.max(1, Math.floor(ratio));

function drawable<Context>(context: Context | null): Context {
  if (!context) throw new Error('This browser cannot draw on a canvas.');
  return context;
}

function isMasked(column: number, row: number): boolean {
  const cut = PANEL_CORNER[Math.min(row, PANEL_HEIGHT - 1 - row)] ?? 0;
  return column < cut || column >= PANEL_WIDTH - cut;
}

function blackenRun(pixels: Uint8ClampedArray, row: number, from: number, to: number) {
  const start = (row * PANEL_WIDTH + from) * 4;
  const end = (row * PANEL_WIDTH + to) * 4;
  pixels.fill(0, start, end);
  for (let alpha = start + 3; alpha < end; alpha += 4) pixels[alpha] = 255;
}

/** The face's pixels on a canvas, with the rounded corners blacked out when `mask` is on. */
function panelImage(face: RenderResult, mask: boolean): OffscreenCanvas {
  const pixels = new Uint8ClampedArray(face.rgba);
  if (mask)
    PANEL_CORNER.forEach((cut, edgeRow) => {
      for (const row of [edgeRow, PANEL_HEIGHT - 1 - edgeRow]) {
        blackenRun(pixels, row, 0, cut);
        blackenRun(pixels, row, PANEL_WIDTH - cut, PANEL_WIDTH);
      }
    });
  const image = new OffscreenCanvas(PANEL_WIDTH, PANEL_HEIGHT);
  drawable(image.getContext('2d')).putImageData(
    new ImageData(pixels, PANEL_WIDTH, PANEL_HEIGHT),
    0,
    0
  );
  return image;
}

/** The grid shade over each panel pixel, {@link NO_LINE} where the corner mask hides it. */
function gridShades(rgba: Uint8ClampedArray, mask: boolean): Uint8Array {
  const shades = new Uint8Array(PANEL_WIDTH * PANEL_HEIGHT);
  for (let index = 0; index < shades.length; index++) {
    const column = index % PANEL_WIDTH;
    const at = index * 4;
    shades[index] =
      mask && isMasked(column, (index - column) / PANEL_WIDTH)
        ? NO_LINE
        : gridShade(rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0);
  }
  return shades;
}

function visibleRange(start: number, cell: number, extent: number, count: number) {
  return {
    first: Math.max(0, Math.floor(-start / cell)),
    end: Math.min(count, Math.ceil((extent - start) / cell)),
  };
}

/** The device-pixel edges of the panel's pixels, shared by the pixels, the grid and the marks. */
function pixelEdges(view: Viewport, ratio: number, canvas: HTMLCanvasElement) {
  const left = view.x + PANEL_ORIGIN.x * view.scale;
  const top = view.y + PANEL_ORIGIN.y * view.scale;
  return {
    x: (column: number) => Math.round((left + column * view.scale) * ratio),
    y: (row: number) => Math.round((top + row * view.scale) * ratio),
    columns: visibleRange(left, view.scale, canvas.width / ratio, PANEL_WIDTH),
    rows: visibleRange(top, view.scale, canvas.height / ratio, PANEL_HEIGHT),
  };
}

type Edges = ReturnType<typeof pixelEdges>;

function fitToElement(canvas: HTMLCanvasElement, ratio: number) {
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
}

/** The visible rows, each column stretched to its device-pixel width; it only ever grows. */
const columnStrips = new OffscreenCanvas(1, 1);

function growToFit(canvas: OffscreenCanvas, width: number, height: number) {
  if (canvas.width < width) canvas.width = width;
  if (canvas.height < height) canvas.height = height;
}

/**
 * Stretches the face onto the device-pixel edges in two passes, columns then rows, so every panel
 * pixel lands exactly between its edges at a few hundred draws whatever the zoom.
 */
function drawPixels(context: CanvasRenderingContext2D, image: OffscreenCanvas, edges: Edges) {
  const { columns, rows } = edges;
  const left = edges.x(columns.first);
  const width = edges.x(columns.end) - left;
  const height = rows.end - rows.first;
  if (width <= 0 || height <= 0) return;

  growToFit(columnStrips, width, height);
  const strips = drawable(columnStrips.getContext('2d'));
  strips.imageSmoothingEnabled = false;
  for (let column = columns.first; column < columns.end; column++) {
    const x = edges.x(column);
    const columnWidth = edges.x(column + 1) - x;
    if (columnWidth > 0)
      strips.drawImage(image, column, rows.first, 1, height, x - left, 0, columnWidth, height);
  }

  context.imageSmoothingEnabled = false;
  for (let row = rows.first; row < rows.end; row++) {
    const y = edges.y(row);
    const rowHeight = edges.y(row + 1) - y;
    if (rowHeight > 0)
      context.drawImage(columnStrips, 0, row - rows.first, width, 1, left, y, width, rowHeight);
  }
}

/** Calls `emit` for each run of equal shades from `first` to `end`, skipping unlined ones. */
function eachRun(
  first: number,
  end: number,
  shadeAt: (index: number) => number,
  emit: (from: number, to: number, shade: number) => void
) {
  let start = first;
  for (let index = first + 1; index <= end; index++) {
    const runGoesOn = index < end && shadeAt(index) === shadeAt(start);
    if (runGoesOn) continue;
    if (shadeAt(start) !== NO_LINE) emit(start, index, shadeAt(start));
    start = index;
  }
}

const onPanel = (column: number, row: number) =>
  column >= 0 && column < PANEL_WIDTH && row >= 0 && row < PANEL_HEIGHT;

/** The line on an edge: its owner's, or its neighbour's when the owner is masked or off the panel. */
const lineBetween = (owner: number, neighbour: number) => (owner === NO_LINE ? neighbour : owner);

/**
 * The grid around the panel's visible pixels: each pixel owns its left and top edge and shades them
 * to contrast with itself; an edge beside a masked or off-panel pixel takes its visible neighbour's
 * shade, so the border pixels are outlined too.
 */
function drawGrid(
  context: CanvasRenderingContext2D,
  shades: Uint8Array,
  edges: Edges,
  width: number
) {
  const { columns, rows } = edges;
  const shadeOf = (column: number, row: number) =>
    onPanel(column, row) ? (shades[row * PANEL_WIDTH + column] ?? NO_LINE) : NO_LINE;
  const centredOn = (edge: number) => edge - Math.floor(width / 2);
  const lines = GRID_LINE_COLOURS.map((colour) => ({ colour, path: new Path2D() }));

  for (let column = columns.first; column <= columns.end; column++) {
    const x = centredOn(edges.x(column));
    eachRun(
      rows.first,
      rows.end,
      (row) => lineBetween(shadeOf(column, row), shadeOf(column - 1, row)),
      (from, to, shade) => {
        lines[shade]?.path.rect(x, edges.y(from), width, edges.y(to) - edges.y(from));
      }
    );
  }
  for (let row = rows.first; row <= rows.end; row++) {
    const y = centredOn(edges.y(row));
    eachRun(
      columns.first,
      columns.end,
      (column) => lineBetween(shadeOf(column, row), shadeOf(column, row - 1)),
      (from, to, shade) => {
        lines[shade]?.path.rect(edges.x(from), y, edges.x(to) - edges.x(from), width);
      }
    );
  }

  for (const { colour, path } of lines) {
    context.fillStyle = colour;
    context.fill(path);
  }
}

function strokeArea(context: CanvasRenderingContext2D, edges: Edges, area: Area) {
  const left = edges.x(area.x1);
  const top = edges.y(area.y1);
  context.strokeRect(left, top, edges.x(area.x2 + 1) - left, edges.y(area.y2 + 1) - top);
}

/** A resize handle's side, in CSS pixels at any zoom. */
const HANDLE_SIZE = 8;

const HANDLE_FILL = 'rgb(255 255 255)';

function drawHandles(context: CanvasRenderingContext2D, edges: Edges, box: Area, ratio: number) {
  const side = Math.round(HANDLE_SIZE * ratio);
  context.fillStyle = HANDLE_FILL;
  context.strokeStyle = SELECTION_COLOUR;
  for (const handle of HANDLES) {
    const { x, y } = handlePoint(box, handle);
    const left = edges.x(x) - Math.floor(side / 2);
    const top = edges.y(y) - Math.floor(side / 2);
    context.fillRect(left, top, side, side);
    context.strokeRect(left, top, side, side);
  }
}

const WHOLE_PANEL: Area = { x1: 0, y1: 0, x2: PANEL_WIDTH - 1, y2: PANEL_HEIGHT - 1 };

function drawPixelView(
  canvas: HTMLCanvasElement,
  image: OffscreenCanvas,
  view: Viewport,
  marks: Marks
) {
  const ratio = window.devicePixelRatio;
  fitToElement(canvas, ratio);
  const context = drawable(canvas.getContext('2d'));
  context.clearRect(0, 0, canvas.width, canvas.height);

  const edges = pixelEdges(view, ratio, canvas);
  const width = lineWidth(ratio);
  drawPixels(context, image, edges);
  if (marks.shades) drawGrid(context, marks.shades, edges, width);

  context.lineWidth = width;
  if (marks.activeArea) {
    context.strokeStyle = ACTIVE_AREA_COLOUR;
    context.setLineDash(ACTIVE_AREA_DASH.map((dash) => dash * ratio));
    strokeArea(context, edges, WHOLE_PANEL);
    context.setLineDash([]);
  }
  if (marks.outline) {
    context.strokeStyle = OUTLINE_COLOUR;
    strokeArea(context, edges, marks.outline);
  }
  if (marks.selection) {
    context.strokeStyle = SELECTION_COLOUR;
    strokeArea(context, edges, marks.selection);
  }
  if (marks.handles) drawHandles(context, edges, marks.handles, ratio);
}

/**
 * The face drawn by the app at any zoom, as Photoshop does: every panel pixel stretched between
 * device-pixel edges, with the pixel grid and the marks on those same edges, so they line up on
 * any screen. The browser's own scaling of a face rounds pixel edges its own way, which a
 * separately drawn grid cannot follow.
 */
export function PixelView({
  face,
  view,
  outline,
  selection,
  handles,
}: {
  readonly face: RenderResult;
  readonly view: Viewport;
  readonly outline: Area | null;
  readonly selection: Area | null;
  /** The box to draw resize handles on, if any. */
  readonly handles: Area | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const mask = useViewer((s) => s.view.mask);
  const activeArea = useViewer((s) => s.view.activeArea);
  const showsGrid = useViewer((s) => s.view.grid) && showsGridAt(view.scale);
  const image = useMemo(() => panelImage(face, mask), [face, mask]);
  const shades = useMemo(
    () => (showsGrid ? gridShades(face.rgba, mask) : undefined),
    [face, mask, showsGrid]
  );

  useLayoutEffect(() => {
    if (canvas.current)
      drawPixelView(canvas.current, image, view, {
        shades,
        activeArea,
        outline,
        selection,
        handles,
      });
  }, [image, view, shades, activeArea, outline, selection, handles]);

  return (
    <canvas
      ref={canvas}
      aria-label="Watch face preview"
      data-testid="pixel-view"
      data-grid={showsGrid}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
