import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { RenderResult } from '@fit3/render';

import { useViewer } from './viewer';

const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');

function rgbAt(rgba: Uint8ClampedArray, offset: number): number {
  const [red = 0, green = 0, blue = 0] = rgba.subarray(offset, offset + 3);
  return (red << 16) | (green << 8) | blue;
}

/** The hovered panel pixel's coordinates and colour, or the panel's size and the zoom. */
export function PixelReadout({
  result,
  zoomLabel,
}: {
  readonly result: RenderResult;
  readonly zoomLabel: string;
}) {
  const pixel = useViewer((s) => s.view.pixel);
  if (!pixel)
    return (
      <span data-testid="readout">
        {PANEL_WIDTH} × {PANEL_HEIGHT} · {zoomLabel}
      </span>
    );
  const index = pixel.y * PANEL_WIDTH + pixel.x;
  const color = `#${hex(rgbAt(result.rgba, index * 4), 6)}`;
  return (
    <span className="flex items-center gap-3" data-testid="readout">
      <span>
        {pixel.x}, {pixel.y}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[3px] ring-1 ring-white/15" style={{ background: color }} />
        {color}
      </span>
      <span>565 0x{hex(result.rgb565[index] ?? 0, 4)}</span>
    </span>
  );
}
