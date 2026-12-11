import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import { useRef, type MouseEvent, type PointerEvent } from 'react';

import { keepsSelection, layerAt } from '@/lib/layers';
import { isLayerShown } from '@/lib/viewer-store';

import { canMove, groupAround, isStill, moveSelected } from './editing';
import { captureRealPointer, useFingers } from './pointers';
import { isResizing } from './resizing';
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

const layerUnder = (boxes: readonly (Area | null)[], event: MouseEvent<HTMLElement>) =>
  layerAt(boxes, pixelAt(event), isShown);

/**
 * Selects the group of the topmost shown layer under the pointer, unless it is selected already
 * or drawn below the selection inside the selection's box.
 */
function selectAt(boxes: readonly (Area | null)[], event: MouseEvent<HTMLElement>) {
  const hit = layerUnder(boxes, event);
  const { select, view } = viewer.getState();
  if (hit === undefined) select([]);
  else if (!keepsSelection(boxes, view.selected, hit, pixelAt(event))) select(groupAround(hit));
  return hit;
}

const selectionCanMove = () => viewer.getState().view.selected.some(canMove);

/**
 * Pressing the panel with a mouse, a pen or one finger selects the topmost shown layer under it,
 * with its whole group, and drags the selected project elements in whole panel pixels, as one edit
 * on release; pressing where no layer is drops the selection. A double-click selects the one layer
 * under the pointer, inside its group. A second finger hands the gesture to the stage, which pans,
 * and the drag gives way, leaving the selection as it was before the first finger landed.
 */
export function useElementDrag(boxes: readonly (Area | null)[]) {
  const from = useRef<{ x: number; y: number }>(undefined);
  const selectedBefore = useRef<readonly number[]>(undefined);
  const end = () => {
    from.current = undefined;
    selectedBefore.current = undefined;
    viewer.getState().setView({ drag: undefined });
  };
  const giveWayToPan = () => {
    const before = selectedBefore.current;
    end();
    if (before) viewer.getState().select(before);
  };
  const fingers = useFingers(giveWayToPan);
  return {
    onPointerDown: (event: PanelPointer) => {
      if (event.button !== 0 || fingers() > 1 || isResizing()) return;
      selectedBefore.current = viewer.getState().view.selected;
      const hit = selectAt(boxes, event);
      if (hit === undefined || !selectionCanMove()) return;
      captureRealPointer(event.currentTarget, event);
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
    onDoubleClick: (event: MouseEvent<HTMLElement>) => {
      const hit = layerUnder(boxes, event);
      if (hit !== undefined) viewer.getState().select([hit]);
    },
  };
}
