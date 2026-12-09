/**
 * The app's one viewer store, the hook that reads it, and frame stepping.
 *
 * @module
 */

import { useStore } from 'zustand';

import { leadAnimation } from '@/lib/layers';
import { createViewerStore, shownStyle, type ViewerState } from '@/lib/viewer-store';

export const viewer = createViewerStore();

export function useViewer<T>(select: (state: ViewerState) => T): T {
  return useStore(viewer, select);
}

/** Move the animations by `frames` of the shown style's lead animation, and pause them. */
export function stepFrames(frames: number): void {
  const { loaded, preview, step } = viewer.getState();
  const lead = loaded && leadAnimation(shownStyle(loaded.face, preview));
  if (lead) step(frames * lead.periodMs);
}
