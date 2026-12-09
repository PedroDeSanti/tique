import { CORNER, PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';

import { boxSize } from '@/lib/layers';

const cornerRun = (x: number, y: number, width: number) => `M${x} ${y}h${width}v1h${-width}z`;

const CORNER_MASK_PATH = CORNER.flatMap((width, row) =>
  [row, PANEL_HEIGHT - 1 - row].flatMap((y) => [
    cornerRun(0, y, width),
    cornerRun(PANEL_WIDTH - width, y, width),
  ])
).join('');

const HAIRLINE = { vectorEffect: 'non-scaling-stroke', strokeWidth: 1, fill: 'none' } as const;

/** What the overlay draws over the panel. */
export interface PanelOverlayProps {
  readonly mask: boolean;
  readonly activeArea: boolean;
  readonly outline: Area | null;
}

/**
 * Vector marks over the panel in its own pixels, sharp at any zoom: the rounded corner mask, the
 * active area's edge and the outline of the hovered layer.
 */
export function PanelOverlay({ mask, activeArea, outline }: PanelOverlayProps) {
  const outlineSize = outline && boxSize(outline);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${PANEL_WIDTH} ${PANEL_HEIGHT}`}
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      shapeRendering="crispEdges"
    >
      {mask ? <path d={CORNER_MASK_PATH} fill="#000" /> : null}
      {activeArea ? (
        <rect
          width={PANEL_WIDTH}
          height={PANEL_HEIGHT}
          stroke="rgb(250 204 21 / 0.7)"
          strokeDasharray="4 3"
          data-testid="active-area"
          {...HAIRLINE}
        />
      ) : null}
      {outline && outlineSize ? (
        <rect
          x={outline.x1}
          y={outline.y1}
          width={outlineSize.width}
          height={outlineSize.height}
          fill="rgb(56 189 248 / 0.14)"
          stroke="rgb(56 189 248)"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </svg>
  );
}
