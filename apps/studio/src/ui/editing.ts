/**
 * The edits the viewer's controls make to the face on screen, through the store.
 *
 * @module
 */

import { aod } from '@fit3/format';

import { isPlaced, moved, shownList, type Offset } from '@/lib/edit';
import type { ViewerState } from '@/lib/viewer-store';

import { viewer } from './viewer';

/** The element list the preview of `state` shows, for `useViewer` to follow. */
export const listShownIn = ({ loaded, preview }: ViewerState) =>
  shownList(preview.aod && loaded !== undefined && aod(loaded.face) !== undefined);

/** The element list the preview shows now. */
export const listShown = () => listShownIn(viewer.getState());

/** Whether the layer at `index` of the shown style is a project element with a place to move. */
export function canMove(index: number): boolean {
  const element = viewer.getState().loaded?.project?.[listShown()][index];
  return element !== undefined && isPlaced(element);
}

export const isStill = ({ dx, dy }: Offset) => dx === 0 && dy === 0;

/** Moves the selected element by `offset`, as one edit. */
export function moveSelected(offset: Offset): void {
  const s = viewer.getState();
  const { loaded, view } = s;
  if (!loaded?.project || view.selected === undefined || isStill(offset)) return;
  s.edit(moved({ project: loaded.project, face: loaded.face }, listShown(), view.selected, offset));
}
