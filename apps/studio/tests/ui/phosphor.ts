/** Opening PHOSPHOR STATUS in the browser tests, from a copy in the origin-private file system. */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';

import { openFolder } from '@/lib/open';
import { viewer } from '@/ui/viewer';
import { FACE_CANVAS_ID } from '@/ui/watch-canvas';

const PHOSPHOR_FILES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../../../projects/phosphor-status/**/*', {
      query: '?url',
      import: 'default',
      eager: true,
    })
  ).map(([path, url]) => [path.replace(/^.*phosphor-status\//, ''), url])
);

const SKELETON_SOURCES =
  'Its skeleton is stock face 69, which the dev API serves from corpus/stock, ' +
  'apps/studio/.cache/stock or, online, Samsung’s store.';

export async function readPhosphor(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const url = PHOSPHOR_FILES[path];
  if (!url) throw new Error(`${path} is not in projects/phosphor-status`);
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

export async function writeFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: BufferSource | string
) {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writer.write(data);
  await writer.close();
}

async function phosphorFolder(name: string): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory();
  await storage.removeEntry(name, { recursive: true }).catch(() => undefined);
  const root = await storage.getDirectoryHandle(name, { create: true });
  await Promise.all(
    Object.keys(PHOSPHOR_FILES).map(async (path) => {
      const parts = path.split('/');
      const folders = parts.slice(0, -1);
      const dir = await folders.reduce(
        async (parent, part) => (await parent).getDirectoryHandle(part, { create: true }),
        Promise.resolve(root)
      );
      await writeFile(dir, parts.at(-1) ?? '', await readPhosphor(path));
    })
  );
  return root;
}

export async function openPhosphor(name: string): Promise<FileSystemDirectoryHandle> {
  const root = await phosphorFolder(name);
  await openFolder(viewer, root);
  const { problems } = viewer.getState();
  if (problems.length > 0)
    throw new Error(`PHOSPHOR STATUS did not compile. ${SKELETON_SOURCES}\n${problems.join('\n')}`);
  return root;
}

export function canvasPixels(): Uint8ClampedArray {
  const ctx = faceCanvas().getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  return ctx.getImageData(0, 0, PANEL_WIDTH, PANEL_HEIGHT).data;
}

/** The face canvas. */
export function faceCanvas(): HTMLCanvasElement {
  const canvas = document.getElementById(FACE_CANVAS_ID);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no face canvas');
  return canvas;
}
