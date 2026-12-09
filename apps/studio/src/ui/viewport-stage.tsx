import type { ReactNode } from 'react';

import { onDevicePixels, type Size } from '@/lib/viewport';

import type { ViewportControls } from './use-viewport';

/**
 * The stage a {@link ViewportControls} moves its content on: it fills its positioned parent and
 * takes the wheel and touches, and shows the content at the view's place and scale. `screen` is
 * drawn over it unscaled, for marks that must stay one device pixel wide.
 */
export function ViewportStage({
  controls,
  content,
  screen,
  children,
}: {
  readonly controls: ViewportControls;
  readonly content: Size;
  readonly screen?: ReactNode;
  readonly children: ReactNode;
}) {
  const { view: placed, attach } = controls;
  const view = placed && onDevicePixels(placed, window.devicePixelRatio);
  return (
    <div ref={attach} className="absolute inset-0 touch-none overflow-hidden" data-testid="stage">
      {view ? (
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: content.width,
            height: content.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        >
          {children}
        </div>
      ) : null}
      {screen}
    </div>
  );
}
