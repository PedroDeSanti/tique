/**
 * A project folder opened with the File System Access API (Chromium): a reader for
 * {@link loadProject} and a cheap signature of every file's size and mtime, which the viewer polls
 * so edits by Claude Code or the CLI reload the face.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import type { Project } from '@fit3/project';

import { claimName } from './names.ts';
import { encodePng } from './png.ts';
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

/** A file copied into a project's `assets/`, and the name it was given there. */
export interface AddedAsset {
  readonly file: File;
  readonly name: string;
}

/**
 * Copies `files` into the folder's `assets/` under names no file there has yet, so no picture an
 * element or an undo step points at is overwritten, and gives each with its `assets/`-relative path.
 */
export async function addAssets(
  folder: FileSystemDirectoryHandle,
  files: readonly File[]
): Promise<AddedAsset[]> {
  await allowWriting(folder);
  const assets = await folder.getDirectoryHandle('assets', { create: true });
  const taken = await namesIn(assets);
  const named = files.map((file) => ({ file, name: claimName(taken, file.name) }));
  await Promise.all(
    named.map(async ({ file, name }) => writeFile(assets, name, await file.arrayBuffer()))
  );
  return named;
}

/** Writes `data` to `path` (`/`-separated) under `root`, making the folders on the way. */
async function writeFileAt(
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

interface FileToWrite {
  readonly path: string;
  readonly data: BufferSource;
}

/**
 * Writes `project`'s `face.json`, each of `pictures` as a PNG under `assets/` and, when the project
 * names a `.bin` as its skeleton, `skeleton` there: the browser's `saveProject` of
 * `@fit3/project/node`. Every picture is encoded before the first file is written.
 */
export async function saveProject(
  folder: FileSystemDirectoryHandle,
  project: Project,
  pictures: ReadonlyMap<string, RgbaImage>,
  skeleton?: Uint8Array<ArrayBuffer>
): Promise<void> {
  const files = await Promise.all(
    [...pictures].map(async ([path, picture]): Promise<FileToWrite> => ({
      path: `assets/${path}`,
      data: await encodePng(picture),
    }))
  );
  if (skeleton && typeof project.skeleton === 'string')
    files.push({ path: project.skeleton, data: skeleton });
  await allowWriting(folder);
  await Promise.all(files.map(({ path, data }) => writeFileAt(folder, path, data)));
  await writeFaceJson(folder, project);
}

async function copyInto(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle) {
  for await (const handle of from.values()) {
    if (handle instanceof FileSystemDirectoryHandle)
      await copyInto(handle, await to.getDirectoryHandle(handle.name, { create: true }));
    else if (handle instanceof FileSystemFileHandle)
      await writeFile(to, handle.name, await handle.getFile());
  }
}

/**
 * Copies every file of project folder `from` into a new folder of `parent` named `name`, or
 * `name-2`, `name-3`… whichever is free, and gives it; nothing already in `parent` is overwritten,
 * and a copy that fails leaves no folder behind.
 */
export async function copyProjectInto(
  from: FileSystemDirectoryHandle,
  parent: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemDirectoryHandle> {
  await allowWriting(parent);
  const folderName = claimName(await namesIn(parent), name);
  const folder = await parent.getDirectoryHandle(folderName, { create: true });
  try {
    await copyInto(from, folder);
  } catch (e) {
    await parent.removeEntry(folderName, { recursive: true });
    throw e;
  }
  return folder;
}
