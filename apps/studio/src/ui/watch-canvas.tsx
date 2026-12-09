import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area, RenderResult } from '@fit3/render';
import { useEffect, useRef, type PointerEvent } from 'react';

import { BODY, FRAME_WIDTH, GLASS, PANEL_INSET } from '@/lib/device';

import { PanelOverlay } from './panel-overlay';
import { viewer, useViewer } from './viewer';

/** The id of the canvas that holds the face at panel resolution, for tests and screenshots. */
export const FACE_CANVAS_ID = 'face-canvas';

/** The zoom from which the pixel grid is drawn. */
export const GRID_MIN_SCALE = 3;

const METAL_FRAME = 'linear-gradient(160deg, oklch(0.42 0 0), oklch(0.2 0 0) 45%, oklch(0.3 0 0))';

/** The panel pixel under the pointer, or `undefined` when it is off the panel. */
function pixelUnder(event: PointerEvent<HTMLElement>): { x: number; y: number } | undefined {
  const panel = event.currentTarget.getBoundingClientRect();
  const x = Math.floor(((event.clientX - panel.left) / panel.width) * PANEL_WIDTH);
  const y = Math.floor(((event.clientY - panel.top) / panel.height) * PANEL_HEIGHT);
  const onPanel = x >= 0 && y >= 0 && x < PANEL_WIDTH && y < PANEL_HEIGHT;
  return onPanel ? { x, y } : undefined;
}

const reportPixel = (pixel: { x: number; y: number } | undefined) =>
  viewer.getState().setView({ pixel });

/**
 * The face in a Fit3 body drawn to scale, one CSS pixel per panel pixel: the metal frame, the
 * black glass and, inset in it, the render at panel resolution under the vector overlay. The
 * panel's black is the glass's, as on the AMOLED. Hovering reports the panel pixel to the store.
 */
export function WatchCanvas({
  result,
  outline,
  scale,
}: {
  readonly result: RenderResult;
  readonly outline: Area | null;
  /** How many screen pixels a panel pixel takes, which decides whether the grid shows. */
  readonly scale: number;
}) {
  const mask = useViewer((s) => s.view.mask);
  const grid = useViewer((s) => s.view.grid);
  const activeArea = useViewer((s) => s.view.activeArea);
  const face = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = face.current?.getContext('2d', { willReadFrequently: true });
    ctx?.putImageData(new ImageData(result.rgba, PANEL_WIDTH, PANEL_HEIGHT), 0, 0);
  }, [result]);

  return (
    <div
      className="shadow-slab"
      style={{
        width: BODY.width,
        height: BODY.height,
        padding: FRAME_WIDTH,
        borderRadius: BODY.radius,
        background: METAL_FRAME,
      }}
    >
      <div
        className="relative bg-black"
        style={{ width: GLASS.width, height: GLASS.height, borderRadius: GLASS.radius }}
      >
        <div
          className="absolute cursor-crosshair"
          style={{
            left: PANEL_INSET.x,
            top: PANEL_INSET.top,
            width: PANEL_WIDTH,
            height: PANEL_HEIGHT,
          }}
          onPointerMove={(event) => reportPixel(pixelUnder(event))}
          onPointerLeave={() => reportPixel(undefined)}
        >
          <canvas
            id={FACE_CANVAS_ID}
            ref={face}
            width={PANEL_WIDTH}
            height={PANEL_HEIGHT}
            aria-label="Watch face preview"
            className="absolute inset-0 size-full [image-rendering:pixelated]"
          />
          <PanelOverlay
            grid={grid && scale >= GRID_MIN_SCALE}
            mask={mask}
            activeArea={activeArea}
            outline={outline}
          />
        </div>
      </div>
    </div>
  );
}
