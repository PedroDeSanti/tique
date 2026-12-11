import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import type { PointerEvent } from 'react';

import { BODY, FRAME_WIDTH, GLASS, PANEL_ORIGIN } from '@/lib/device';

import { pixelAt, useElementDrag } from './element-drag';
import { TransformBox } from './transform-box';
import { viewer } from './viewer';

const METAL_FRAME = 'linear-gradient(160deg, oklch(0.42 0 0), oklch(0.2 0 0) 45%, oklch(0.3 0 0))';

/** The panel pixel under the pointer, or `undefined` when it is off the panel. */
function pixelUnder(event: PointerEvent<HTMLElement>): { x: number; y: number } | undefined {
  const { x, y } = pixelAt(event);
  const onPanel = x >= 0 && y >= 0 && x < PANEL_WIDTH && y < PANEL_HEIGHT;
  return onPanel ? { x, y } : undefined;
}

/** Where the panel sits on the glass. */
const PANEL_PLACE = {
  left: PANEL_ORIGIN.x - FRAME_WIDTH,
  top: PANEL_ORIGIN.y - FRAME_WIDTH,
  width: PANEL_WIDTH,
  height: PANEL_HEIGHT,
} as const;

const reportPixel = (pixel: { x: number; y: number } | undefined) =>
  viewer.getState().setView({ pixel });

/**
 * A Fit3 body drawn to scale, one CSS pixel per panel pixel: the metal frame and the black glass,
 * which the pixel view lights where the panel sits. Hovering the panel reports its pixel to the
 * store; pressing it selects the layer under the pointer, among the rendered `boxes`, and drags it.
 * The selection's transform box sits over the panel, its handles `scale` times smaller than the
 * body so they keep their size on screen.
 */
export function WatchCanvas({
  boxes,
  scale,
}: {
  readonly boxes: readonly (Area | null)[];
  readonly scale: number;
}) {
  const { onPointerMove: dragTo, ...pressHandlers } = useElementDrag(boxes);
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
          data-testid="panel"
          style={PANEL_PLACE}
          {...pressHandlers}
          onPointerMove={(event) => {
            reportPixel(pixelUnder(event));
            dragTo(event);
          }}
          onPointerLeave={() => reportPixel(undefined)}
        />
        <TransformBox boxes={boxes} scale={scale} place={PANEL_PLACE} />
      </div>
    </div>
  );
}
