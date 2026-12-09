/**
 * The app's one viewer store and the hook that reads it.
 *
 * @module
 */

import { useStore } from 'zustand';

import { createViewerStore, fitZoom, type ViewerState } from '@/lib/viewer-store';

/** The viewer store of the page. */
export const viewer = createViewerStore();
viewer.getState().setView({ zoom: fitZoom(window.innerHeight) });

/** Reads `select` of the viewer state, re-rendering when it changes. */
export function useViewer<T>(select: (state: ViewerState) => T): T {
  return useStore(viewer, select);
}
