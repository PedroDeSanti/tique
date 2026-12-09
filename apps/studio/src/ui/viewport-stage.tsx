import type { ReactNode } from 'react';

import type { Size } from '@/lib/viewport';

import type { ViewportControls } from './use-viewport';

/**
 * The stage a {@link ViewportControls} moves its content on: it fills its positioned parent and
 * takes the wheel and touches, and shows the content at the view's place and scale.
 */
export function ViewportStage({
  controls,
  content,
  children,
}: {
  readonly controls: ViewportControls;
  readonly content: Size;
  readonly children: ReactNode;
}) {
  const { view, attach } = controls;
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
    </div>
  );
}
