import { CORNER, PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { RenderResult } from '@fit3/render';
import { useEffect, useRef, useState, type PointerEvent } from 'react';

import type { Bounds } from '@/lib/layers';

import { useViewer } from './viewer';

/** The id of the canvas that holds the face at panel resolution, for tests and screenshots. */
export const FACE_CANVAS_ID = 'face-canvas';

interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** The bezel's black glass around the panel, per zoom step. */
const GLASS = 6;
/** The glass's corner radius per zoom step: at most 3.4 × the glass keeps the panel's corners inside. */
const SCREEN_RADIUS = 20;
/** The metal frame around the glass, per zoom step. */
const FRAME = 3;

const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');

function drawOverlay(
  canvas: HTMLCanvasElement,
  zoom: number,
  mask: boolean,
  grid: boolean,
  outline: Bounds | undefined
) {
  const dpr = window.devicePixelRatio || 1;
  const s = zoom * dpr;
  canvas.width = PANEL_WIDTH * s;
  canvas.height = PANEL_HEIGHT * s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (grid && zoom >= 3) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    for (let x = 1; x < PANEL_WIDTH; x++) ctx.fillRect(x * s, 0, dpr, canvas.height);
    for (let y = 1; y < PANEL_HEIGHT; y++) ctx.fillRect(0, y * s, canvas.width, dpr);
  }
  if (mask) {
    ctx.fillStyle = '#000';
    CORNER.forEach((n, row) => {
      for (const y of [row, PANEL_HEIGHT - 1 - row]) {
        ctx.fillRect(0, y * s, n * s, s);
        ctx.fillRect((PANEL_WIDTH - n) * s, y * s, n * s, s);
      }
    });
  }
  if (outline) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = 'rgb(56, 189, 248)';
    ctx.lineWidth = dpr;
    const r = [outline.x * s, outline.y * s, outline.width * s, outline.height * s] as const;
    ctx.fillRect(...r);
    ctx.strokeRect(r[0] + dpr / 2, r[1] + dpr / 2, r[2] - dpr, r[3] - dpr);
  }
}

/**
 * The face in a Fit3-shaped bezel: the render at panel resolution, scaled 1–3× with
 * pixelated sampling, under an overlay with the pixel grid, the corner mask and the outline of
 * the hovered layer. Hovering reads out the pixel's coordinates and colour.
 */
export function WatchCanvas({
  result,
  outline,
}: {
  readonly result: RenderResult;
  readonly outline: Bounds | undefined;
}) {
  const zoom = useViewer((s) => s.view.zoom);
  const mask = useViewer((s) => s.view.mask);
  const grid = useViewer((s) => s.view.grid);
  const face = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [pixel, setPixel] = useState<Pixel | undefined>(undefined);

  useEffect(() => {
    const ctx = face.current?.getContext('2d', { willReadFrequently: true });
    ctx?.putImageData(
      new ImageData(new Uint8ClampedArray(result.rgba), PANEL_WIDTH, PANEL_HEIGHT),
      0,
      0
    );
  }, [result]);

  useEffect(() => {
    if (overlay.current) drawOverlay(overlay.current, zoom, mask, grid, outline);
  }, [zoom, mask, grid, outline]);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientX - box.left) / zoom);
    const y = Math.floor((event.clientY - box.top) / zoom);
    setPixel(x >= 0 && y >= 0 && x < PANEL_WIDTH && y < PANEL_HEIGHT ? { x, y } : undefined);
  };

  const width = PANEL_WIDTH * zoom;
  const height = PANEL_HEIGHT * zoom;
  const glass = GLASS * zoom;
  const radius = SCREEN_RADIUS * zoom;
  const frame = FRAME * zoom;
  const i = pixel ? (pixel.y * PANEL_WIDTH + pixel.x) * 4 : 0;
  const rgb = pixel
    ? (result.rgba[i]! << 16) | (result.rgba[i + 1]! << 8) | result.rgba[i + 2]!
    : 0;

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex h-5 items-center gap-3 font-mono text-[11px] text-muted-foreground tabular-nums">
        {pixel ? (
          <>
            <span>
              {pixel.x}, {pixel.y}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="size-3 rounded-[3px] ring-1 ring-white/15"
                style={{ background: `#${hex(rgb, 6)}` }}
              />
              #{hex(rgb, 6)}
            </span>
            <span>565 0x{hex(result.rgb565[pixel.y * PANEL_WIDTH + pixel.x] ?? 0, 4)}</span>
          </>
        ) : (
          <span>
            {PANEL_WIDTH} × {PANEL_HEIGHT} · {zoom}×
          </span>
        )}
      </div>
      <div
        className="shadow-slab"
        style={{
          padding: frame,
          borderRadius: radius + frame,
          background:
            'linear-gradient(160deg, oklch(0.42 0 0), oklch(0.2 0 0) 45%, oklch(0.3 0 0))',
        }}
      >
        <div
          className="bg-black ring-1 ring-white/5"
          style={{ padding: glass, borderRadius: radius }}
        >
          <div
            className="relative cursor-crosshair"
            style={{ width, height }}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setPixel(undefined)}
          >
            <canvas
              id={FACE_CANVAS_ID}
              ref={face}
              width={PANEL_WIDTH}
              height={PANEL_HEIGHT}
              aria-label="Watch face preview"
              className="absolute inset-0 size-full [image-rendering:pixelated]"
            />
            <canvas
              ref={overlay}
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
