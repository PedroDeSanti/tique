/** Opening PHOSPHOR STATUS in the browser tests, from a copy in the origin-private file system. */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { parseProject, type Project } from '@fit3/project';

import { openFolder } from '@/lib/open';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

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

/** Opens a fresh copy of PHOSPHOR STATUS, its face.json first changed by `change` when given. */
export async function openPhosphor(
  name: string,
  change?: (project: Project) => Project
): Promise<FileSystemDirectoryHandle> {
  const root = await phosphorFolder(name);
  if (change) {
    const project = parseProject(new TextDecoder().decode(await readPhosphor('face.json')));
    await writeFile(root, 'face.json', JSON.stringify(change(project), null, 2));
  }
  await openFolder(viewer, root);
  const { problems } = viewer.getState();
  if (problems.length > 0)
    throw new Error(`PHOSPHOR STATUS did not compile. ${SKELETON_SOURCES}\n${problems.join('\n')}`);
  return root;
}

function element<T extends Element>(testId: string, type: new () => T): T {
  const found = document.querySelector(`[data-testid="${testId}"]`);
  if (!(found instanceof type)) throw new Error(`no ${testId}`);
  return found;
}

/** The body's hover target over the panel, at the panel's place on the page. */
export const panelElement = () => element('panel', HTMLElement);

const panelRect = () => panelElement().getBoundingClientRect();

/** The face as the pixel view shows it, one sample at the centre of each panel pixel. */
export function canvasPixels(): Uint8ClampedArray {
  const canvas = element('pixel-view', HTMLCanvasElement);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2d context');
  const shown = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const panel = panelRect();
  const page = canvas.getBoundingClientRect();
  const ratio = canvas.width / page.width;
  const centre = (start: number, size: number, index: number, count: number) =>
    Math.floor((start + ((index + 0.5) * size) / count) * ratio);
  const pixels = new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * 4);
  for (let row = 0; row < PANEL_HEIGHT; row++)
    for (let column = 0; column < PANEL_WIDTH; column++) {
      const x = centre(panel.left - page.left, panel.width, column, PANEL_WIDTH);
      const y = centre(panel.top - page.top, panel.height, row, PANEL_HEIGHT);
      const from = (y * canvas.width + x) * 4;
      pixels.set(shown.subarray(from, from + 4), (row * PANEL_WIDTH + column) * 4);
    }
  return pixels;
}
