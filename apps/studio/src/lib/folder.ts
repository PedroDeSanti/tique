/**
 * A project folder opened with the File System Access API (Chromium): a reader for
 * {@link loadProject} and a cheap signature of every file's size and mtime, which the viewer polls
 * so edits by Claude Code or the CLI reload the face.
 *
 * @module
 */

import type { ReadFile } from './project.ts';

/** Reads `path` (`/`-separated) under `root`. */
export function folderReader(root: FileSystemDirectoryHandle): ReadFile {
  return async (path) => {
    const parts = path.split('/').filter((p) => p && p !== '.');
    if (parts.includes('..')) throw new Error(`${path} leaves the project folder`);
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      // oxlint-disable-next-line no-await-in-loop -- each folder is found in the one before it
      dir = await dir.getDirectoryHandle(part);
    }
    const file = await (await dir.getFileHandle(parts.at(-1) ?? '')).getFile();
    return new Uint8Array(await file.arrayBuffer());
  };
}

/** `path size mtime` of every file under `dir`, sorted; equal strings mean nothing changed. */
export async function folderSignature(
  dir: FileSystemDirectoryHandle,
  prefix = ''
): Promise<string> {
  const handles: FileSystemHandle[] = [];
  for await (const handle of dir.values()) if (!handle.name.startsWith('.')) handles.push(handle);
  const lines = await Promise.all(
    handles.map(async (handle) => {
      const path = `${prefix}${handle.name}`;
      if (handle instanceof FileSystemDirectoryHandle) return folderSignature(handle, `${path}/`);
      if (!(handle instanceof FileSystemFileHandle)) return '';
      const file = await handle.getFile();
      return `${path} ${file.size} ${file.lastModified}`;
    })
  );
  return lines.toSorted().join('\n');
}
