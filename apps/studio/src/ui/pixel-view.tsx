import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area, RenderResult } from '@fit3/render';
import { useEffect, useMemo, useRef } from 'react';

import { FRAME_WIDTH, PANEL_CORNER, PANEL_INSET } from '@/lib/device';
import { GRID_LINE_COLOURS, gridShade, showsGridAt } from '@/lib/pixel-grid';
import type { Viewport } from '@/lib/viewport';

/** The panel's top-left corner in the drawn body, in body pixels. */
const PANEL_ORIGIN = { x: FRAME_WIDTH + PANEL_INSET.x, y: FRAME_WIDTH + PANEL_INSET.top };

const OUTLINE_COLOUR = 'rgb(56 189 248)';
const ACTIVE_AREA_COLOUR = 'rgb(250 204 21 / 0.7)';
const ACTIVE_AREA_DASH = [4, 3];

/** The shade of a pixel that carries no grid line: one hidden by the corner mask. */
const NO_LINE = 255;

/** What the pixel view draws beside the face itself. */
export interface PixelViewMarks {
  readonly grid: boolean;
  readonly mask: boolean;
  readonly activeArea: boolean;
  readonly outline: Area | null;
}

/** The face ready to draw: its pixels on a canvas and the grid shade over each. */
interface PreparedPanel {
  readonly image: OffscreenCanvas;
  readonly shades: Uint8Array;
}

/** The whole device pixels that fit in one CSS pixel, and never thinner than one. */
const lineWidth = (ratio: number) => Math.max(1, Math.floor(ratio));

function isMasked(column: number, row: number): boolean {
  const cornerRow = Math.min(row, PANEL_HEIGHT - 1 - row);
  const cut = PANEL_CORNER[cornerRow] ?? 0;
  return column < cut || column >= PANEL_WIDTH - cut;
}

function preparePanel(face: RenderResult, mask: boolean): PreparedPanel {
  const pixels = new Uint8ClampedArray(face.rgba);
  const shades = new Uint8Array(PANEL_WIDTH * PANEL_HEIGHT);
  for (let index = 0; index < shades.length; index++) {
    const column = index % PANEL_WIDTH;
    const at = index * 4;
    const hidden = mask && isMasked(column, (index - column) / PANEL_WIDTH);
    if (hidden) pixels.set([0, 0, 0, 255], at);
    const [red = 0, green = 0, blue = 0] = pixels.subarray(at, at + 3);
    shades[index] = hidden ? NO_LINE : gridShade(red, green, blue);
  }
  const image = new OffscreenCanvas(PANEL_WIDTH, PANEL_HEIGHT);
  image.getContext('2d')?.putImageData(new ImageData(pixels, PANEL_WIDTH, PANEL_HEIGHT), 0, 0);
  return { image, shades };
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
function drawPixels(context: CanvasRenderingContext2D, panel: PreparedPanel, edges: Edges) {
  const { columns, rows } = edges;
  const left = edges.x(columns.first);
  const width = edges.x(columns.end) - left;
  const height = rows.end - rows.first;
  if (width <= 0 || height <= 0) return;

  growToFit(columnStrips, width, height);
  const strips = columnStrips.getContext('2d');
  if (!strips) return;
  strips.imageSmoothingEnabled = false;
  for (let column = columns.first; column < columns.end; column++) {
    const x = edges.x(column);
    const columnWidth = edges.x(column + 1) - x;
    if (columnWidth > 0)
      strips.drawImage(
        panel.image,
        column,
        rows.first,
        1,
        height,
        x - left,
        0,
        columnWidth,
        height
      );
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
 * The grid around the panel's visible pixels: each pixel owns its left and top edge and shades
 * them to contrast with itself, an edge next to a masked or off-panel pixel takes its visible
 * neighbour's shade, so the border pixels are outlined too, and runs of one shade are filled
 * together, one fill per shade.
 */
function drawGrid(
  context: CanvasRenderingContext2D,
  panel: PreparedPanel,
  edges: Edges,
  width: number
) {
  const { columns, rows } = edges;
  const shadeOf = (column: number, row: number) =>
    onPanel(column, row) ? (panel.shades[row * PANEL_WIDTH + column] ?? NO_LINE) : NO_LINE;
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

const WHOLE_PANEL: Area = { x1: 0, y1: 0, x2: PANEL_WIDTH - 1, y2: PANEL_HEIGHT - 1 };

function drawPixelView(
  canvas: HTMLCanvasElement,
  panel: PreparedPanel,
  view: Viewport,
  marks: PixelViewMarks
) {
  const ratio = window.devicePixelRatio;
  fitToElement(canvas, ratio);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);

  const edges = pixelEdges(view, ratio, canvas);
  const width = lineWidth(ratio);
  drawPixels(context, panel, edges);
  if (marks.grid && showsGridAt(view.scale)) drawGrid(context, panel, edges, width);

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
  marks,
}: {
  readonly face: RenderResult;
  readonly view: Viewport;
  readonly marks: PixelViewMarks;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useMemo(() => preparePanel(face, marks.mask), [face, marks.mask]);

  useEffect(function redrawOnEveryRender() {
    const element = canvas.current;
    if (!element) return undefined;
    const redraw = () => drawPixelView(element, panel, view, marks);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    return () => observer.disconnect();
  });

  return (
    <canvas
      ref={canvas}
      aria-label="Watch face preview"
      data-testid="pixel-view"
      data-grid={marks.grid && showsGridAt(view.scale)}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
