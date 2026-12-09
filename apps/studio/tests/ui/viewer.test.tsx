import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { openFolder } from '@/lib/open';
import { renderOptions } from '@/lib/viewer-store';
import { App } from '@/ui/app';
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

const DONUT_PERIOD_MS = 83;

const SKELETON_SOURCES =
  'Its skeleton is stock face 69, which the dev API serves from corpus/stock, ' +
  'apps/studio/.cache/stock or, online, Samsung’s store.';

async function readPhosphor(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const url = PHOSPHOR_FILES[path];
  if (!url) throw new Error(`${path} is not in projects/phosphor-status`);
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

async function writeFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: BufferSource | string
) {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writer.write(data);
  await writer.close();
}

/** A fresh copy of PHOSPHOR STATUS in the origin private file system, as folder `name`. */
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

/** Open PHOSPHOR STATUS in the viewer, or fail with why it did not compile. */
async function openPhosphor(name: string): Promise<FileSystemDirectoryHandle> {
  const root = await phosphorFolder(name);
  await openFolder(viewer, root);
  const { problems } = viewer.getState();
  if (problems.length > 0)
    throw new Error(`PHOSPHOR STATUS did not compile. ${SKELETON_SOURCES}\n${problems.join('\n')}`);
  return root;
}

function canvasPixels(): Uint8ClampedArray {
  const canvas = document.getElementById(FACE_CANVAS_ID);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no face canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  return ctx.getImageData(0, 0, PANEL_WIDTH, PANEL_HEIGHT).data;
}

const donutFrame = () => Math.floor(viewer.getState().preview.elapsedMs / DONUT_PERIOD_MS);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  viewer.getState().setPreview({ aod: false, playing: true, elapsedMs: 0 });
});

describe('the viewer', () => {
  test('puts the render of the current preview on the canvas unchanged', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-pixels');
    await expect.element(screen.getByTestId('title')).toHaveTextContent('PHOSPHOR bitmap');

    for (const patch of [{ elapsedMs: 415 }, { elapsedMs: 1411, aod: true }]) {
      viewer.getState().setPreview({ ...patch, playing: false });
      const { loaded, preview, fonts } = viewer.getState();
      if (!loaded) throw new Error('nothing loaded');
      const expected = renderFace(loaded.face, renderOptions(preview, fonts, new Date())).rgba;
      await expect.poll(() => canvasPixels().every((v, i) => v === expected[i])).toBe(true);
    }
    await expect
      .element(screen.getByRole('list', { name: 'Layers' }))
      .toHaveTextContent('aod_hour_tens');
  });

  test('plays the animation at the face fps', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-fps');
    await expect.element(screen.getByTestId('frame')).toHaveTextContent('12 fps');

    const [startFrame, startedAt] = [donutFrame(), performance.now()];
    await pause(1500);
    const framesPerSecond = (donutFrame() - startFrame) / ((performance.now() - startedAt) / 1000);
    expect(framesPerSecond).toBeGreaterThan(10);
    expect(framesPerSecond).toBeLessThan(13.5);
  });

  test('reloads a project folder when one of its files changes', async () => {
    const screen = await render(<App />);
    const root = await openPhosphor('phosphor-edit');
    await expect.element(screen.getByTestId('title')).toHaveTextContent('PHOSPHOR bitmap');

    const json = new TextDecoder().decode(await readPhosphor('face.json'));
    await writeFile(root, 'face.json', json.replace('"PHOSPHOR bitmap"', '"Edited"'));
    await expect
      .element(screen.getByTestId('title'), { timeout: 10_000 })
      .toHaveTextContent('Edited');
  });

  test('stops watching a deleted folder with one error', async () => {
    await render(<App />);
    await openPhosphor('phosphor-deleted');
    let reports = 0;
    const unsubscribe = viewer.subscribe((state, previous) => {
      if (state.problems !== previous.problems) reports += 1;
    });
    await (
      await navigator.storage.getDirectory()
    ).removeEntry('phosphor-deleted', {
      recursive: true,
    });
    await expect
      .poll(() => viewer.getState().problems.join())
      .toContain('watching phosphor-deleted');
    await pause(2000);
    unsubscribe();
    expect(reports).toBe(1);
  });
});
