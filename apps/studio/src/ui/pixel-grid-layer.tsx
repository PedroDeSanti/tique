import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { useEffect, useRef } from 'react';

import { gridOpacity } from '@/lib/pixel-grid';
import type { Viewport } from '@/lib/viewport';

import { FACE_CANVAS_ID } from './watch-canvas';

/** About one CSS pixel, and never thinner than a device pixel. */
const lineWidth = (ratio: number) => Math.max(1, Math.round(ratio));

function drawGrid(canvas: HTMLCanvasElement, face: HTMLElement, opacity: number) {
  const ratio = window.devicePixelRatio;
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  const context = canvas.getContext('2d');
  if (!context) return;

  const stage = canvas.getBoundingClientRect();
  const panel = face.getBoundingClientRect();
  const cell = panel.width / PANEL_WIDTH;
  const panelLeft = panel.left - stage.left;
  const panelTop = panel.top - stage.top;
  const toDevice = (cssPixels: number) => Math.round(cssPixels * ratio);
  const width = lineWidth(ratio);
  const onEdge = (devicePixels: number) => devicePixels - Math.floor(width / 2);
  const top = toDevice(panelTop);
  const left = toDevice(panelLeft);
  const columnHeight = toDevice(panelTop + panel.height) - top;
  const rowWidth = toDevice(panelLeft + panel.width) - left;

  context.fillStyle = `rgb(128 128 128 / ${opacity})`;
  for (let column = 1; column < PANEL_WIDTH; column++) {
    context.fillRect(onEdge(toDevice(panelLeft + column * cell)), top, width, columnHeight);
  }
  for (let row = 1; row < PANEL_HEIGHT; row++) {
    context.fillRect(left, onEdge(toDevice(panelTop + row * cell)), rowWidth, width);
  }
}

/**
 * The pixel grid in screen space, about one CSS pixel wide at every zoom, as in Photoshop, laid on
 * the face canvas where the browser placed it. It sits outside the zoomed stage because the
 * stage's CSS scale would thicken any line drawn inside it.
 */
export function PixelGridLayer({ view }: { readonly view: Viewport }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const opacity = gridOpacity(view.scale);

  useEffect(function redrawOnEveryMoveOfTheFace() {
    const element = canvas.current;
    const face = document.getElementById(FACE_CANVAS_ID);
    if (!element || !face) return undefined;
    const redraw = () => drawGrid(element, face, opacity);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    return () => observer.disconnect();
  });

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
