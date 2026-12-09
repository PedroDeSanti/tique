/**
 * Opening faces into the viewer store: a project folder, a `.bin` or a stock face. Each reports
 * failure through the store and keeps the face on screen.
 *
 * @module
 */

import type { StoreApi } from 'zustand/vanilla';

import { folderReader } from './folder.ts';
import { loadProject, openBin, ProjectLoadError, type ReadFile } from './project.ts';
import { fetchStock } from './stock.ts';
import type { ViewerState } from './viewer-store.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Compile the project `read` reaches and show it as `name`. */
export async function openProject(
  store: StoreApi<ViewerState>,
  name: string,
  read: ReadFile,
  handle?: FileSystemDirectoryHandle
) {
  store.getState().begin();
  try {
    const out = await loadProject(read, fetchStock);
    store.getState().show({
      source: handle ? { kind: 'project', name, handle } : { kind: 'project', name },
      face: out.face,
      bytes: out.bytes,
      project: out.project,
      issues: out.issues,
      warnings: out.warnings,
    });
  } catch (e) {
    store.getState().fail(e instanceof ProjectLoadError ? e.problems : [message(e)]);
  }
}

/** Open the project folder `handle`. */
export function openFolder(store: StoreApi<ViewerState>, handle: FileSystemDirectoryHandle) {
  return openProject(store, handle.name, folderReader(handle), handle);
}

/** Show `.bin` `bytes` as `name`. */
export function openBinBytes(store: StoreApi<ViewerState>, name: string, bytes: Uint8Array) {
  try {
    const { face, issues } = openBin(bytes);
    store.getState().show({
      source: { kind: 'bin', name },
      face,
      bytes,
      project: undefined,
      issues,
      warnings: [],
    });
  } catch (e) {
    store.getState().fail([`${name}: ${message(e)}`]);
  }
}

/** Fetch stock face `id` through the dev proxy and show it. */
export async function openStock(store: StoreApi<ViewerState>, id: number, name = '') {
  store.getState().begin();
  try {
    const bytes = await fetchStock(id);
    const { face, issues } = openBin(bytes);
    const label = `${String(id).padStart(5, '0')}${name ? ` ${name}` : ''}`;
    store.getState().show({
      source: { kind: 'stock', id, name: label },
      face,
      bytes,
      project: undefined,
      issues,
      warnings: [],
    });
  } catch (e) {
    store.getState().fail([`stock face ${id}: ${message(e)}`]);
  }
}
