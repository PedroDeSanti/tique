import { useEffect, useRef } from 'react';

import type { Thumbnail } from '@/lib/thumbnails';

/** The side of the square a thumbnail is fitted in by default, in CSS pixels. */
const THUMBNAIL_SIDE_PX = 40;

/** The largest whole scale that fits `thumbnail` in the square, or a fraction when it is larger. */
function fittedScale(thumbnail: Thumbnail, side: number): number {
  const fit = side / Math.max(thumbnail.width, thumbnail.height);
  return fit >= 1 ? Math.floor(fit) : fit;
}

/**
 * A layer drawn alone on black, pixel for pixel, scaled to fit a square of `side` CSS pixels with
 * `padding` around it.
 */
export function LayerThumbnail({
  thumbnail,
  side = THUMBNAIL_SIDE_PX,
  padding = 0,
}: {
  readonly thumbnail: Thumbnail | null;
  readonly side?: number;
  readonly padding?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && thumbnail)
      ctx.putImageData(new ImageData(thumbnail.rgba, thumbnail.width, thumbnail.height), 0, 0);
  }, [thumbnail]);

  const scale = thumbnail ? fittedScale(thumbnail, side - 2 * padding) : 1;
  return (
    <span
      className="grid flex-none place-items-center overflow-hidden rounded-[8px] bg-black ring-1 ring-white/10"
      style={{ width: side, height: side }}
    >
      {thumbnail ? (
        <canvas
          ref={canvas}
          width={thumbnail.width}
          height={thumbnail.height}
          data-testid="layer-thumbnail"
          className="[image-rendering:pixelated]"
          style={{ width: thumbnail.width * scale, height: thumbnail.height * scale }}
        />
      ) : null}
    </span>
  );
}
