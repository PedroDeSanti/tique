import { CORNER, PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';

import { boxSize } from '@/lib/layers';

const GRID_PATH = [
  ...Array.from({ length: PANEL_WIDTH - 1 }, (_, i) => `M${i + 1} 0V${PANEL_HEIGHT}`),
  ...Array.from({ length: PANEL_HEIGHT - 1 }, (_, i) => `M0 ${i + 1}H${PANEL_WIDTH}`),
].join('');

const cornerRun = (x: number, y: number, width: number) => `M${x} ${y}h${width}v1h${-width}z`;

const CORNER_MASK_PATH = CORNER.flatMap((width, row) =>
  [row, PANEL_HEIGHT - 1 - row].flatMap((y) => [
    cornerRun(0, y, width),
    cornerRun(PANEL_WIDTH - width, y, width),
  ])
).join('');

/** A faint neutral grey, so the grid shows over the black panel and lit pixels without weighing on them. */
const GRID_STROKE = 'rgb(128 128 128)';

const HAIRLINE = { vectorEffect: 'non-scaling-stroke', strokeWidth: 1, fill: 'none' } as const;

/** One device pixel wide: a CSS-pixel line would cover a sixth of each panel pixel on a 3× phone at 6× zoom. */
const devicePixelLine = () => ({ ...HAIRLINE, strokeWidth: 1 / window.devicePixelRatio });

/** What the overlay draws over the panel. */
export interface PanelOverlayProps {
  /** The pixel grid's opacity, 0 to leave it out. */
  readonly gridOpacity: number;
  readonly mask: boolean;
  readonly activeArea: boolean;
  readonly outline: Area | null;
}

/**
 * Vector marks over the panel in its own pixels, sharp at any zoom: the pixel grid, the rounded
 * corner mask, the active area's edge and the outline of the hovered layer.
 */
export function PanelOverlay({ gridOpacity, mask, activeArea, outline }: PanelOverlayProps) {
  const outlineSize = outline && boxSize(outline);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${PANEL_WIDTH} ${PANEL_HEIGHT}`}
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      shapeRendering="crispEdges"
    >
      {gridOpacity > 0 ? (
        <path
          d={GRID_PATH}
          stroke={GRID_STROKE}
          strokeOpacity={gridOpacity}
          data-testid="pixel-grid"
          {...devicePixelLine()}
        />
      ) : null}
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
