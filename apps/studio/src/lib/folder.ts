/**
 * A project folder opened with the File System Access API (Chromium): a reader for
 * {@link loadProject} and a cheap signature of every file's size and mtime, which the viewer polls
 * so edits by Claude Code or the CLI reload the face.
 *
 * @module
 */

import type { Project } from '@fit3/project';

import { claimName } from './names.ts';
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

let queuedWrites: Promise<void> = Promise.resolve();

async function allowWriting(folder: FileSystemDirectoryHandle): Promise<void> {
  const permission = (await folder.requestPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (permission !== 'granted')
    throw new Error(`the browser did not allow writing to ${folder.name}`);
}

async function writeFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: string | BufferSource | Blob
): Promise<void> {
  const file = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await file.write(data);
    await file.close();
  } catch (e) {
    await file.abort();
    throw e;
  }
}

async function writeFaceJson(folder: FileSystemDirectoryHandle, project: Project): Promise<void> {
  await allowWriting(folder);
  await writeFile(folder, 'face.json', `${JSON.stringify(project, null, 2)}\n`);
}

/**
 * Writes `project` to the folder's `face.json` once the writes before it are done, so the last
 * project written is the one left in the file.
 */
export function writeProject(folder: FileSystemDirectoryHandle, project: Project): Promise<void> {
  const write = queuedWrites.then(() => writeFaceJson(folder, project));
  queuedWrites = write.catch(() => undefined);
  return write;
}

/** The names of the files in `dir`, in lower case. */
export async function namesIn(dir: FileSystemDirectoryHandle): Promise<Set<string>> {
  const names = new Set<string>();
  for await (const name of dir.keys()) names.add(name.toLowerCase());
  return names;
}

/**
 * Copies `files` into the folder's `assets/` under names no file there has yet, so no picture an
 * element or an undo step points at is overwritten, and gives their `assets/`-relative paths.
 */
export async function addAssets(
  folder: FileSystemDirectoryHandle,
  files: readonly File[]
): Promise<string[]> {
  await allowWriting(folder);
  const assets = await folder.getDirectoryHandle('assets', { create: true });
  const taken = await namesIn(assets);
  const named = files.map((file) => ({ file, name: claimName(taken, file.name) }));
  await Promise.all(
    named.map(async ({ file, name }) => writeFile(assets, name, await file.arrayBuffer()))
  );
  return named.map(({ name }) => name);
}

/** Writes `data` to `path` (`/`-separated) under `root`, making the folders on the way. */
export async function writeFileAt(
  root: FileSystemDirectoryHandle,
  path: string,
  data: BufferSource
): Promise<void> {
  const parts = path.split('/');
  const dir = await parts
    .slice(0, -1)
    .reduce(
      async (parent, part) => (await parent).getDirectoryHandle(part, { create: true }),
      Promise.resolve(root)
    );
  await writeFile(dir, parts.at(-1) ?? '', data);
}

async function copyInto(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle) {
  for await (const handle of from.values()) {
    if (handle instanceof FileSystemDirectoryHandle)
      await copyInto(handle, await to.getDirectoryHandle(handle.name, { create: true }));
    else if (handle instanceof FileSystemFileHandle)
      await writeFile(to, handle.name, await handle.getFile());
  }
}

/** Copies every file of project folder `from` into `to`, which must not hold a project yet. */
export async function copyProject(
  from: FileSystemDirectoryHandle,
  to: FileSystemDirectoryHandle
): Promise<void> {
  await allowWriting(to);
  if ((await namesIn(to)).has('face.json'))
    throw new Error(`${to.name} already holds a face; pick an empty folder`);
  await copyInto(from, to);
}
