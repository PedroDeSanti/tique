import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { useEffect, useRef } from 'react';

import { FRAME_WIDTH, PANEL_INSET } from '@/lib/device';
import { gridOpacity } from '@/lib/pixel-grid';
import { crispView, type Viewport } from '@/lib/viewport';

/** The panel's top-left corner in the drawn body, in body pixels. */
const PANEL_ORIGIN = { x: FRAME_WIDTH + PANEL_INSET.x, y: FRAME_WIDTH + PANEL_INSET.top };

/** About one CSS pixel, and never thinner than a device pixel. */
const lineWidth = (ratio: number) => Math.max(1, Math.round(ratio));

function drawGrid(canvas: HTMLCanvasElement, placed: Viewport, opacity: number) {
  const ratio = window.devicePixelRatio;
  const view = crispView(placed, ratio);
  const width = lineWidth(ratio);
  const onEdge = (devicePixels: number) => devicePixels - Math.floor(width / 2);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  const context = canvas.getContext('2d');
  if (!context) return;

  const toDevice = (cssPixels: number) => Math.round(cssPixels * ratio);
  const panelLeft = view.x + PANEL_ORIGIN.x * view.scale;
  const panelTop = view.y + PANEL_ORIGIN.y * view.scale;
  const top = toDevice(panelTop);
  const left = toDevice(panelLeft);
  const columnHeight = toDevice(panelTop + PANEL_HEIGHT * view.scale) - top;
  const rowWidth = toDevice(panelLeft + PANEL_WIDTH * view.scale) - left;

  context.fillStyle = `rgb(128 128 128 / ${opacity})`;
  for (let column = 1; column < PANEL_WIDTH; column++) {
    context.fillRect(onEdge(toDevice(panelLeft + column * view.scale)), top, width, columnHeight);
  }
  for (let row = 1; row < PANEL_HEIGHT; row++) {
    context.fillRect(left, onEdge(toDevice(panelTop + row * view.scale)), rowWidth, width);
  }
}

/**
 * The pixel grid in screen space, about one CSS pixel wide at every zoom, as in Photoshop. It sits
 * outside the zoomed stage because the stage's CSS scale would thicken any line drawn inside it.
 */
export function PixelGridLayer({ view }: { readonly view: Viewport }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const opacity = gridOpacity(view.scale);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const redraw = () => drawGrid(element, view, opacity);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [view, opacity]);

  if (opacity === 0) return null;
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-testid="pixel-grid"
      data-opacity={opacity}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
