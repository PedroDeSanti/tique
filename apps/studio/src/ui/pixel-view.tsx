import { CORNER, PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area, RenderResult } from '@fit3/render';
import { useEffect, useRef } from 'react';

import { FRAME_WIDTH, PANEL_INSET } from '@/lib/device';
import { gridOpacity } from '@/lib/pixel-grid';
import type { Viewport } from '@/lib/viewport';

/** The panel's top-left corner in the drawn body, in body pixels. */
const PANEL_ORIGIN = { x: FRAME_WIDTH + PANEL_INSET.x, y: FRAME_WIDTH + PANEL_INSET.top };

const OUTLINE_COLOUR = 'rgb(56 189 248)';
const ACTIVE_AREA_COLOUR = 'rgb(250 204 21 / 0.7)';
const ACTIVE_AREA_DASH = [4, 3];

/** What the pixel view draws beside the face itself. */
export interface PixelViewMarks {
  readonly grid: boolean;
  readonly mask: boolean;
  readonly activeArea: boolean;
  readonly outline: Area | null;
}

/** About one CSS pixel, and never thinner than a device pixel. */
const lineWidth = (ratio: number) => Math.max(1, Math.round(ratio));

function isMasked(column: number, row: number): boolean {
  const cornerRow = Math.min(row, PANEL_HEIGHT - 1 - row);
  const cut = CORNER[cornerRow] ?? 0;
  return column < cut || column >= PANEL_WIDTH - cut;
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

function fillPixels(
  context: CanvasRenderingContext2D,
  face: RenderResult,
  edges: Edges,
  mask: boolean
) {
  const { columns, rows } = edges;
  for (let row = rows.first; row < rows.end; row++) {
    const top = edges.y(row);
    const height = edges.y(row + 1) - top;
    for (let column = columns.first; column < columns.end; column++) {
      const at = (row * PANEL_WIDTH + column) * 4;
      context.fillStyle =
        mask && isMasked(column, row)
          ? '#000'
          : `rgb(${face.rgba[at]} ${face.rgba[at + 1]} ${face.rgba[at + 2]})`;
      const left = edges.x(column);
      context.fillRect(left, top, edges.x(column + 1) - left, height);
    }
  }
}

function drawGrid(context: CanvasRenderingContext2D, edges: Edges, width: number, opacity: number) {
  const { columns, rows } = edges;
  const centredOn = (edge: number) => edge - Math.floor(width / 2);
  const top = edges.y(rows.first);
  const left = edges.x(columns.first);
  const height = edges.y(rows.end) - top;
  const span = edges.x(columns.end) - left;
  context.fillStyle = `rgb(128 128 128 / ${opacity})`;
  for (let column = Math.max(1, columns.first); column < columns.end; column++) {
    context.fillRect(centredOn(edges.x(column)), top, width, height);
  }
  for (let row = Math.max(1, rows.first); row < rows.end; row++) {
    context.fillRect(left, centredOn(edges.y(row)), span, width);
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
  face: RenderResult,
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
  fillPixels(context, face, edges, marks.mask);
  if (marks.grid) drawGrid(context, edges, width, gridOpacity(view.scale));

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
 * The face at high zoom drawn by the app, as Photoshop does: every panel pixel a rectangle between
 * device-pixel edges, with the pixel grid and the marks on those same edges, so they line up on
 * any screen. The browser's own scaling of the face underneath rounds pixel edges its own way,
 * which a separately drawn grid cannot follow.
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

  useEffect(function redrawOnEveryRender() {
    const element = canvas.current;
    if (!element) return undefined;
    const redraw = () => drawPixelView(element, face, view, marks);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    return () => observer.disconnect();
  });

  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-testid="pixel-view"
      data-grid-opacity={marks.grid ? gridOpacity(view.scale) : 0}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
