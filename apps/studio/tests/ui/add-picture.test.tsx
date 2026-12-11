import { styles, type RgbaImage } from '@fit3/format';
import { beforeEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { decodePng, pngFile } from '@/lib/png';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

const COMPILE_MS = 15_000;

function picture(width: number, height: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++)
    data.set([(i * 7) % 256, (i * 13) % 256, 90, 255], i * 4);
  return { width, height, data };
}

const widgetCount = () => {
  const face = viewer.getState().loaded?.face;
  return face && styles(face)[0]?.widgets.length;
};

const elementIds = () => viewer.getState().loaded?.project?.style.map((element) => element.id);

const isSettled = () => !viewer.getState().unsaved && !viewer.getState().loaded?.faceBehind;

async function addPicture(name: string, width: number, height: number) {
  const input = document.querySelector('input[type="file"][accept="image/png"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no picture input');
  await userEvent.upload(input, await pngFile(name, picture(width, height)));
}

async function assetSize(name: string) {
  const source = viewer.getState().loaded?.source;
  if (source?.kind !== 'project') throw new Error('no project open');
  const assets = await source.handle.getDirectoryHandle('assets');
  const file = await (await assets.getFileHandle(name)).getFile();
  const { width, height } = await decodePng(new Uint8Array(await file.arrayBuffer()));
  return `${width}×${height}`;
}

async function assetNames() {
  const source = viewer.getState().loaded?.source;
  if (source?.kind !== 'project') throw new Error('no project open');
  const names: string[] = [];
  for await (const name of (await source.handle.getDirectoryHandle('assets')).keys())
    names.push(name);
  return names;
}

async function newFace() {
  const screen = await render(<App />);
  await screen.getByRole('button', { name: 'New face' }).first().click();
  await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(1);
  return screen;
}

beforeEach(() => {
  viewer.setState({ loaded: undefined, problems: [] });
});

describe('adding pictures to a new face', () => {
  test('keeps a picture bigger than the panel whole, and draws all of it to drag around', async () => {
    const screen = await newFace();

    await addPicture('maze.png', 758, 758);
    await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(2);
    expect(await assetSize('maze.png')).toBe('758×758');
    expect(viewer.getState().problems).toEqual([]);
    expect(viewer.getState().notices).toEqual([]);
    const maze = screen.getByRole('button', { name: /^1 maze/ });
    await expect.element(maze).toHaveTextContent('758×758');
  });

  test('scales a picture bigger than four panels down, and the next picture adds too', async () => {
    const screen = await newFace();

    await addPicture('maze.png', 2048, 2048);
    await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(2);
    await expect
      .element(screen.getByRole('status'))
      .toHaveTextContent(
        'maze.png was 2048×2048; scaled to 1024×1024, the largest a picture can be'
      );
    expect(await assetSize('maze.png')).toBe('1024×1024');
    await screen.getByRole('button', { name: 'Dismiss' }).click();
    await expect.element(screen.getByRole('status')).not.toBeInTheDocument();

    await addPicture('small.png', 251, 242);
    await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(3);
    expect(viewer.getState().problems).toEqual([]);
    expect(elementIds()).toEqual(['background', 'maze', 'small']);
  });

  test('refuses a picture the face cannot hold, and the next picture still adds', async () => {
    const screen = await newFace();
    await addPicture('one.png', 256, 402);
    await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(2);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);

    await addPicture('two.png', 256, 402);
    await expect
      .poll(() => viewer.getState().problems.join('\n'), { timeout: COMPILE_MS })
      .toMatch(/pictures need \d+ bytes/);
    expect(elementIds()).toEqual(['background', 'one']);
    expect(await assetNames()).not.toContain('two.png');

    await addPicture('small.png', 251, 242);
    await expect.poll(elementIds, { timeout: COMPILE_MS }).toEqual(['background', 'one', 'small']);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);
    expect(widgetCount()).toBe(3);
    await expect.poll(() => viewer.getState().problems, { timeout: COMPILE_MS }).toEqual([]);

    await expect
      .element(screen.getByRole('region', { name: 'Element' }))
      .toHaveTextContent('small');
    await screen.getByRole('button', { name: 'Remove' }).click();
    await expect.poll(elementIds).toEqual(['background', 'one']);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);
    expect(viewer.getState().problems).toEqual([]);
  });
});
