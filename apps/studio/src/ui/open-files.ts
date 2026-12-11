/**
 * Opening faces from the page: the folder picker, a picked or dropped `.bin`, a drop; and saving
 * a face made in the browser to a folder.
 *
 * @module
 */

import { errorMessage } from '@fit3/format';

import { copyProject } from '@/lib/folder';
import { openFolder, showBin } from '@/lib/open';

import { viewer } from './viewer';

/** Whether this browser can open a folder (the File System Access API, Chromium). */
export const canOpenFolder = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

/** Ask for a project folder and open it; a cancelled picker does nothing. */
export async function pickFolder(): Promise<void> {
  const handle = await window.showDirectoryPicker?.({ mode: 'read' }).catch(() => undefined);
  if (handle) await openFolder(viewer, handle);
}

/** The files picked in `input`, emptying it so that picking the same file again is a change. */
export function takePickedFiles(input: HTMLInputElement): File[] {
  const files = [...(input.files ?? [])];
  input.value = '';
  return files;
}

export async function openBinFile(file: File): Promise<void> {
  showBin(viewer, { kind: 'bin', name: file.name }, new Uint8Array(await file.arrayBuffer()));
}

/** Open what was dropped on the page: a project folder or a `.bin`. */
export async function openDropped(items: DataTransferItemList): Promise<void> {
  const item = [...items].find((i) => i.kind === 'file');
  if (!item) return;
  const file = item.getAsFile();
  const handle = await item.getAsFileSystemHandle?.();
  if (handle instanceof FileSystemDirectoryHandle) await openFolder(viewer, handle);
  else if (file) await openBinFile(file);
}

/**
 * Ask for an empty folder, copy the face made in the browser in `from` into it and open it from
 * there, so it live-reloads from the folder; a cancelled picker does nothing.
 */
export async function saveToFolder(from: FileSystemDirectoryHandle): Promise<void> {
  const to = await window.showDirectoryPicker?.({ mode: 'readwrite' }).catch(() => undefined);
  if (!to) return;
  try {
    await copyProject(from, to);
  } catch (e) {
    const { request, fail } = viewer.getState();
    fail(request, [`saving to ${to.name}: ${errorMessage(e)}`]);
    return;
  }
  await openFolder(viewer, to);
}
