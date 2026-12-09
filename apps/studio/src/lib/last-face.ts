/**
 * The face last on screen, kept in IndexedDB so that the viewer opens it again when the browser
 * reloads the page, as phones do with tabs left in the background.
 *
 * @module
 */

import type { StoreApi } from 'zustand/vanilla';

import { openFolder, showBin } from './open.ts';
import type { FaceSource, Loaded, ViewerState } from './viewer-store.ts';

const DATABASE = 'fit3-studio';
const FACES = 'faces';
const LAST_FACE = 'last';

/** A project folder by its handle, or a `.bin` or stock face by its bytes. */
type SavedFace =
  | { readonly source: Extract<FaceSource, { kind: 'project' }> }
  | { readonly source: Exclude<FaceSource, { kind: 'project' }>; readonly bytes: Uint8Array };

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE, 1);
  request.addEventListener('upgradeneeded', () => request.result.createObjectStore(FACES));
  return settled(request);
}

async function faces(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const database = await openDatabase();
  return database.transaction(FACES, mode).objectStore(FACES);
}

function savedFace({ source, bytes }: Loaded): SavedFace {
  return source.kind === 'project' ? { source } : { source, bytes };
}

const lastFaceIn = (store: IDBObjectStore): IDBRequest<SavedFace | undefined> =>
  store.get(LAST_FACE);

/** Keeps `loaded` as the face to open again after a reload. */
export async function rememberFace(loaded: Loaded): Promise<void> {
  await settled((await faces('readwrite')).put(savedFace(loaded), LAST_FACE));
}

/** Whether the folder can still be read without asking, as after the user granted it for good. */
async function canRead(folder: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    await folder.getFileHandle('face.json');
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the face last on screen, unless another open has begun meanwhile or the folder it came
 * from can no longer be read without asking.
 */
export async function restoreLastFace(store: StoreApi<ViewerState>): Promise<void> {
  const saved = await settled(lastFaceIn(await faces('readonly')));
  if (!saved) return;
  const readable = 'bytes' in saved || (await canRead(saved.source.handle));
  const nothingOpenedSince = store.getState().request === 0;
  if (!readable || !nothingOpenedSince) return;
  if ('bytes' in saved) showBin(store, saved.source, saved.bytes);
  else await openFolder(store, saved.source.handle);
}
