/**
 * Faces made in the browser, with no folder of their own: each is a project folder in the
 * origin-private file system, so it opens, live-reloads and exports like any other, and survives a
 * reload. A new one starts as a blank canvas on stock face 69, whose `.bin` it keeps as its
 * skeleton so that it recompiles without the network.
 *
 * @module
 */

import { blankFace, CUSTOM_FACE_IDS, decompile, parseProject, type Project } from '@fit3/project';

import { folderReader, namesIn, saveProject } from './folder.ts';
import { claimName, slugOf } from './names.ts';
import { fetchStock } from './stock.ts';

/** The stock face a new face is built on, as `bun fit3 new` does. */
const SKELETON_STOCK_ID = 69;
const SKELETON_FILE = 'skeleton.bin';

const NAME = 'New face';
const BROWSER_FACES = 'faces';

async function facesFolder(): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory();
  return storage.getDirectoryHandle(BROWSER_FACES, { create: true });
}

export async function isInBrowser(folder: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    const storage = await navigator.storage.getDirectory();
    const faces = await storage.getDirectoryHandle(BROWSER_FACES);
    return (await faces.resolve(folder)) !== null;
  } catch {
    return false;
  }
}

/** A face kept in this browser: its folder and its project. */
export interface BrowserFace {
  readonly folder: FileSystemDirectoryHandle;
  readonly project: Project;
}

async function projectIn(folder: FileSystemDirectoryHandle): Promise<Project | undefined> {
  return folderReader(folder)('face.json')
    .then((bytes) => parseProject(new TextDecoder().decode(bytes)))
    .catch(() => undefined);
}

/** The faces kept in this browser, by folder name. */
export async function browserFaces(): Promise<BrowserFace[]> {
  const faces: BrowserFace[] = [];
  for await (const folder of (await facesFolder()).values()) {
    if (!(folder instanceof FileSystemDirectoryHandle)) continue;
    const project = await projectIn(folder);
    if (project) faces.push({ folder, project });
  }
  return faces.toSorted((a, b) => a.folder.name.localeCompare(b.folder.name));
}

/** Deletes the face kept in this browser in `folder`, files and all. */
export async function deleteBrowserFace(folder: FileSystemDirectoryHandle): Promise<void> {
  await (await facesFolder()).removeEntry(folder.name, { recursive: true });
}

function freeFaceId(faces: readonly BrowserFace[]): number {
  const taken = new Set(faces.map(({ project }) => project.faceId));
  for (let id = CUSTOM_FACE_IDS.first; id <= CUSTOM_FACE_IDS.last; id++)
    if (!taken.has(id)) return id;
  throw new Error(
    `every custom face id (${CUSTOM_FACE_IDS.first}–${CUSTOM_FACE_IDS.last}) is taken by a face kept in this browser; delete one under “In this browser” in the stock faces menu, then try again`
  );
}

/**
 * Makes a blank face in a new folder of this browser's own and gives the folder. Asks the browser
 * to keep its storage for good, which it may refuse; a face that cannot be written whole leaves no
 * folder behind.
 */
export async function createNewFace(): Promise<FileSystemDirectoryHandle> {
  await navigator.storage.persist();
  const faceId = freeFaceId(await browserFaces());
  const skeleton = await fetchStock(SKELETON_STOCK_ID);
  const { project, assets } = blankFace(
    decompile(skeleton, { skeleton: SKELETON_FILE, faceId, name: NAME })
  );
  const faces = await facesFolder();
  const name = claimName(await namesIn(faces), slugOf(NAME));
  const folder = await faces.getDirectoryHandle(name, { create: true });
  try {
    await saveProject(folder, project, assets, skeleton);
  } catch (e) {
    await faces.removeEntry(name, { recursive: true });
    throw e;
  }
  return folder;
}
