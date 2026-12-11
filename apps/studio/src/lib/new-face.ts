/**
 * Faces made in the browser, with no folder of their own: each is a project folder in the
 * origin-private file system, so it opens, live-reloads and exports like any other, and survives a
 * reload. A new one starts as a blank canvas on stock face 69.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import { decompile, parseProject, type Project } from '@fit3/project';

import { filledPanel } from './fill.ts';
import { folderReader, namesIn, writeFileAt, writeProject } from './folder.ts';
import { claimName } from './names.ts';
import { encodePng } from './png.ts';
import { assetPaths } from './project.ts';
import { fetchStock } from './stock.ts';

/** The stock face a new face is built on, as `bun fit3 new` does. */
const SKELETON = 69;

const NAME = 'New face';
const FOLDER = 'new-face';
const BROWSER_FACES = 'faces';
const BACKGROUND = 'background.png';
const BLACK = '#000000';

/** The face ids the band leaves to custom faces. */
const FIRST_FACE_ID = 201;
const LAST_FACE_ID = 250;

/** The folder that holds the faces made in this browser. */
async function browserFaces(): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory();
  return storage.getDirectoryHandle(BROWSER_FACES, { create: true });
}

/** Whether `folder` is a face made in this browser rather than a folder on disk. */
export async function isInBrowser(folder: FileSystemDirectoryHandle): Promise<boolean> {
  return (await (await browserFaces()).resolve(folder)) !== null;
}

async function projectIn(folder: FileSystemDirectoryHandle): Promise<Project | undefined> {
  return folderReader(folder)('face.json').then(
    (bytes) => parseProject(new TextDecoder().decode(bytes)),
    () => undefined
  );
}

/** The first custom face id none of the faces in `faces` has, or the first of all when all are. */
async function freeFaceId(faces: FileSystemDirectoryHandle): Promise<number> {
  const taken = new Set<number>();
  for await (const handle of faces.values())
    if (handle instanceof FileSystemDirectoryHandle) {
      const project = await projectIn(handle);
      if (project) taken.add(project.faceId);
    }
  for (let id = FIRST_FACE_ID; id <= LAST_FACE_ID; id++) if (!taken.has(id)) return id;
  return FIRST_FACE_ID;
}

/**
 * A blank face on `skeleton`'s bytes: of the style only its bottom picture, made plain black, and
 * the always-on display as it is, since the band will not take one without its widgets. No
 * thumbnail, so the compiler renders one. Gives the project and the pictures it names.
 */
export function blankFace(
  skeleton: Uint8Array,
  faceId: number
): { project: Project; pictures: Map<string, RgbaImage> } {
  const { project, assets } = decompile(skeleton, { skeleton: SKELETON, faceId, name: NAME });
  const [background] = project.style;
  if (background?.kind !== 'image')
    throw new Error(`stock face ${SKELETON} no longer starts with a picture`);
  const blank: Project = {
    ...project,
    preview: undefined,
    style: [{ ...background, id: 'background', image: BACKGROUND }],
  };
  const pictures = new Map([[BACKGROUND, filledPanel(BLACK)]]);
  for (const path of assetPaths(blank)) {
    const picture = assets.get(path);
    if (picture) pictures.set(path, picture);
  }
  return { project: blank, pictures };
}

/** Makes a blank face in a new folder of this browser's own and gives the folder. */
export async function createNewFace(): Promise<FileSystemDirectoryHandle> {
  const faces = await browserFaces();
  const { project, pictures } = blankFace(await fetchStock(SKELETON), await freeFaceId(faces));
  const folder = await faces.getDirectoryHandle(claimName(await namesIn(faces), FOLDER), {
    create: true,
  });
  await Promise.all(
    [...pictures].map(async ([path, picture]) =>
      writeFileAt(folder, `assets/${path}`, await encodePng(picture))
    )
  );
  await writeProject(folder, project);
  return folder;
}
