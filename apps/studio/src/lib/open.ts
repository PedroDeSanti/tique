/**
 * Opening faces into the viewer store: a project folder, a `.bin`, a stock face or a new face. Each
 * open takes a request from the store, so a slower earlier open cannot replace a later one; a
 * failure keeps the face on screen.
 *
 * @module
 */

import { errorMessage } from '@fit3/format';
import type { StoreApi } from 'zustand/vanilla';

import { folderReader } from './folder.ts';
import { createNewFace, isInBrowser } from './new-face.ts';
import { loadProject, openBin, ProjectLoadError } from './project.ts';
import { fetchStock } from './stock.ts';
import type { FaceSource, Loaded, ViewerState } from './viewer-store.ts';

type ProjectSource = Extract<FaceSource, { kind: 'project' }>;

async function sourceShowing(
  loaded: Loaded | undefined,
  handle: FileSystemDirectoryHandle
): Promise<ProjectSource | undefined> {
  const source = loaded?.source;
  return source?.kind === 'project' && (await source.handle.isSameEntry(handle))
    ? source
    : undefined;
}

function binLoaded(source: FaceSource, bytes: Uint8Array): Loaded {
  return { source, bytes, ...openBin(bytes), project: undefined, warnings: [] };
}

export function openFolder(store: StoreApi<ViewerState>, handle: FileSystemDirectoryHandle) {
  return reloadFolder(store, handle, store.getState().begin());
}

/**
 * Compile the project folder `handle` and show it for the open `request`, without marking the
 * viewer busy. The face keeps playing where it was when it is the folder already on screen.
 */
export async function reloadFolder(
  store: StoreApi<ViewerState>,
  handle: FileSystemDirectoryHandle,
  request: number
) {
  try {
    const compiled = await loadProject(folderReader(handle), fetchStock);
    const shown = await sourceShowing(store.getState().loaded, handle);
    const source: ProjectSource = shown ?? {
      kind: 'project',
      name: handle.name,
      handle,
      inBrowser: await isInBrowser(handle),
    };
    const loaded: Loaded = { source, ...compiled };
    if (shown) store.getState().reload(request, loaded);
    else store.getState().show(request, loaded);
  } catch (e) {
    const problems = e instanceof ProjectLoadError ? e.problems : [errorMessage(e)];
    store.getState().fail(request, problems);
  }
}

/** Show the face in `bytes`, from a `.bin` or the stock catalogue as `source` says. */
export function showBin(
  store: StoreApi<ViewerState>,
  source: Exclude<FaceSource, { kind: 'project' }>,
  bytes: Uint8Array
) {
  const request = store.getState().begin();
  try {
    store.getState().show(request, binLoaded(source, bytes));
  } catch (e) {
    store.getState().fail(request, [`${source.name} (${bytes.length} bytes): ${errorMessage(e)}`]);
  }
}

/** Fetch stock face `id` through the dev proxy and show it. */
export async function openStock(store: StoreApi<ViewerState>, id: number, name = '') {
  const request = store.getState().begin();
  try {
    const bytes = await fetchStock(id);
    const label = `${String(id).padStart(5, '0')}${name ? ` ${name}` : ''}`;
    store.getState().show(request, binLoaded({ kind: 'stock', id, name: label }, bytes));
  } catch (e) {
    store.getState().fail(request, [`stock face ${id}: ${errorMessage(e)}`]);
  }
}

export async function openNewFace(store: StoreApi<ViewerState>) {
  const request = store.getState().begin();
  try {
    await reloadFolder(store, await createNewFace(), request);
  } catch (e) {
    store.getState().fail(request, [`no new face: ${errorMessage(e)}`]);
  }
}
