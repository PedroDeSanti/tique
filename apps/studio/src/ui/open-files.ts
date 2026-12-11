/**
 * Opening faces from the page: the folder picker, a picked or dropped `.bin`, a drop.
 *
 * @module
 */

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
