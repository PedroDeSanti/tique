/**
 * A project folder opened with the File System Access API (Chromium): a reader for
 * {@link loadProject} and a cheap signature of every file's size and mtime, which the viewer polls
 * so edits by Claude Code or the CLI reload the face.
 *
 * @module
 */

import type { Project } from '@fit3/project';

import type { ReadFile } from './project.ts';

/** Reads `path` (`/`-separated) under `root`. */
export function folderReader(root: FileSystemDirectoryHandle): ReadFile {
  return async (path) => {
    const parts = path.split('/').filter((p) => p && p !== '.');
    if (parts.includes('..')) throw new Error(`${path} leaves the project folder`);
    const dir = await parts
      .slice(0, -1)
      .reduce(
        async (parent, part) => (await parent).getDirectoryHandle(part),
        Promise.resolve(root)
      );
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

/** Each write waits for the one before, so the last project written is the one left in the file. */
let lastWrite: Promise<void> = Promise.resolve();

async function writeFaceJson(folder: FileSystemDirectoryHandle, project: Project): Promise<void> {
  const permission = (await folder.requestPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (permission !== 'granted')
    throw new Error(`the browser did not allow writing to ${folder.name}`);
  const file = await (await folder.getFileHandle('face.json')).createWritable();
  await file.write(`${JSON.stringify(project, null, 2)}\n`);
  await file.close();
}

/** Writes `project` to the folder's `face.json`, asking once for permission to write to it. */
export function writeProject(folder: FileSystemDirectoryHandle, project: Project): Promise<void> {
  const write = lastWrite.then(() => writeFaceJson(folder, project));
  lastWrite = write.catch(() => undefined);
  return write;
}
