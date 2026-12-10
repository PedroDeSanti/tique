import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import { useRef, type MouseEvent, type PointerEvent } from 'react';

import { layerAt } from '@/lib/layers';
import { isLayerShown } from '@/lib/viewer-store';

import { canMove, isStill, moveSelected } from './editing';
import { viewer } from './viewer';

type PanelPointer = PointerEvent<HTMLElement>;

/** The panel pixel under the pointer, which may lie off the panel. */
export function pixelAt(event: MouseEvent<HTMLElement>): { x: number; y: number } {
  const panel = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.floor(((event.clientX - panel.left) / panel.width) * PANEL_WIDTH),
    y: Math.floor(((event.clientY - panel.top) / panel.height) * PANEL_HEIGHT),
  };
}

const isShown = (index: number) => isLayerShown(viewer.getState().view, index);

function selectAt(boxes: readonly (Area | null)[], event: MouseEvent<HTMLElement>) {
  const hit = layerAt(boxes, pixelAt(event), isShown);
  viewer.getState().select(hit);
  return hit;
}

const isTouch = (event: MouseEvent) =>
  event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch';

/**
 * Pressing the panel with a mouse or pen selects the topmost shown layer under it and drags a
 * project element in whole panel pixels, as one edit on release; a tap selects without dragging,
 * since one finger pans the stage.
 */
export function useElementDrag(boxes: readonly (Area | null)[]) {
  const from = useRef<{ x: number; y: number }>(undefined);
  const end = () => {
    from.current = undefined;
    viewer.getState().setView({ drag: undefined });
  };
  return {
    onPointerDown: (event: PanelPointer) => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      const hit = selectAt(boxes, event);
      if (hit === undefined || !canMove(hit)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      from.current = pixelAt(event);
    },
    onPointerMove: (event: PanelPointer) => {
      if (!from.current) return;
      const at = pixelAt(event);
      const drag = { dx: at.x - from.current.x, dy: at.y - from.current.y };
      viewer.getState().setView({ drag: isStill(drag) ? undefined : drag });
    },
    onPointerUp: () => {
      const { drag } = viewer.getState().view;
      if (from.current && drag) moveSelected(drag);
      end();
    },
    onPointerCancel: end,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (isTouch(event)) selectAt(boxes, event);
    },
  };
}
