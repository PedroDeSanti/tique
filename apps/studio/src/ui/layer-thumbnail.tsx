import { useEffect, useRef } from 'react';

import type { Thumbnail } from '@/lib/thumbnails';

/** The side of the square a thumbnail is fitted in, in CSS pixels. */
const THUMBNAIL_SIDE = 40;

/** The largest whole scale that fits `thumbnail` in the square, or a fraction when it is larger. */
function fittedScale(thumbnail: Thumbnail): number {
  const fit = THUMBNAIL_SIDE / Math.max(thumbnail.width, thumbnail.height);
  return fit >= 1 ? Math.floor(fit) : fit;
}

/** A layer drawn alone on black, pixel for pixel, scaled to fit a 40 px square. */
export function LayerThumbnail({ thumbnail }: { readonly thumbnail: Thumbnail | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && thumbnail)
      ctx.putImageData(new ImageData(thumbnail.rgba, thumbnail.width, thumbnail.height), 0, 0);
  }, [thumbnail]);

  const scale = thumbnail ? fittedScale(thumbnail) : 1;
  return (
    <span
      className="grid flex-none place-items-center overflow-hidden rounded-[8px] bg-black ring-1 ring-white/10"
      style={{ width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE }}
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
