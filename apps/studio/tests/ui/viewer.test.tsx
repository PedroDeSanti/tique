import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { openFolder, openProject } from '@/lib/open';
import type { ReadFile } from '@/lib/project';
import { renderOptions } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import { FACE_CANVAS_ID } from '@/ui/watch-canvas';

/** The URL of every PHOSPHOR STATUS file, by its path in the folder. */
const FILES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../../../projects/phosphor-status/**/*', {
      query: '?url',
      import: 'default',
      eager: true,
    })
  ).map(([path, url]) => [path.replace(/^.*phosphor-status\//, ''), url])
);

/** Whether the skeleton (stock 00069, local only) is there to compile onto. */
const HAS_SKELETON =
  Object.keys(import.meta.glob('../../../../corpus/stock/SM-R390_00069_256x402.bin')).length > 0;

const read: ReadFile = async (path) => {
  const url = FILES[path];
  if (!url) throw new Error(`${path} is not in the fixture`);
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
};

/** The face canvas's pixels. */
function canvasPixels(): Uint8ClampedArray {
  const canvas = document.getElementById(FACE_CANVAS_ID);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no face canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  return ctx.getImageData(0, 0, PANEL_WIDTH, PANEL_HEIGHT).data;
}

afterEach(() => {
  viewer.getState().setPreview({ aod: false, playing: true, frame: 0 });
});

describe.skipIf(!HAS_SKELETON)('the viewer', () => {
  test('shows PHOSPHOR STATUS pixel for pixel as @fit3/render draws it', async () => {
    const screen = await render(<App />);
    await openProject(viewer, 'phosphor-status', read);
    expect(viewer.getState().problems).toEqual([]);
    await expect.element(screen.getByTestId('title')).toHaveTextContent('PHOSPHOR bitmap');

    for (const patch of [{ frame: 5 }, { frame: 17, aod: true }]) {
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
    await openProject(viewer, 'phosphor-status', read);
    viewer.getState().setPreview({ frame: 0, playing: true });
    await expect.element(screen.getByTestId('frame')).toHaveTextContent('12 fps');
    await expect.poll(() => viewer.getState().preview.frame).toBeGreaterThan(3);
  });

  test('reloads a project folder when one of its files changes', async () => {
    const root = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('phosphor', {
      create: true,
    });
    await Promise.all(
      Object.keys(FILES).map(async (path) => {
        const parts = path.split('/');
        let dir = root;
        for (const part of parts.slice(0, -1))
          dir = await dir.getDirectoryHandle(part, { create: true });
        const writer = await (
          await dir.getFileHandle(parts.at(-1) ?? '', { create: true })
        ).createWritable();
        await writer.write(await read(path));
        await writer.close();
      })
    );
    const screen = await render(<App />);
    await openFolder(viewer, root);
    await expect.element(screen.getByTestId('title')).toHaveTextContent('PHOSPHOR bitmap');

    const json = new TextDecoder()
      .decode(await read('face.json'))
      .replace('"PHOSPHOR bitmap"', '"Edited"');
    const writer = await (await root.getFileHandle('face.json')).createWritable();
    await writer.write(json);
    await writer.close();
    await expect
      .element(screen.getByTestId('title'), { timeout: 10_000 })
      .toHaveTextContent('Edited');
  });
});
