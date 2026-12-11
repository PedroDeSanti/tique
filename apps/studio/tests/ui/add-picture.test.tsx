import { parse, pictureMemory, styles, type RgbaImage } from '@fit3/format';
import { beforeEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { decodePng, pngFile } from '@/lib/png';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

const COMPILE_MS = 15_000;

const OPAQUE = 255;
const SEE_THROUGH = 200;
const KIB = 1024;
/** What the band holds for an opaque picture cut to the panel: RGB565, its trailer and header. */
const PANEL_RGB565_BYTES = 256 * 402 * 2 + 4 + 64;
/** What the band holds for a see-through picture cut to the panel: RGB565 and alpha, its trailer and header. */
const PANEL_RGB565A_BYTES = 256 * 402 * 3 + 4 + 64;

function picture(width: number, height: number, alpha = OPAQUE): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++)
    data.set([(i * 7) % 256, (i * 13) % 256, 90, alpha], i * 4);
  return { width, height, data };
}

const widgetCount = () => {
  const face = viewer.getState().loaded?.face;
  return face && styles(face)[0]?.widgets.length;
};

const elementIds = () => viewer.getState().loaded?.project?.style.map((element) => element.id);

const isSettled = () => !viewer.getState().unsaved && !viewer.getState().loaded?.faceBehind;

async function addPicture(name: string, width: number, height: number, alpha = OPAQUE) {
  const input = document.querySelector('input[type="file"][accept="image/png"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no picture input');
  await userEvent.upload(input, await pngFile(name, picture(width, height, alpha)));
}

/** The picture memory of the face on screen, as the validator counts it on the compiled bytes. */
function memoryOnScreen() {
  const bytes = viewer.getState().loaded?.bytes;
  const style = bytes && styles(parse(bytes))[0];
  if (!style) throw new Error('no face compiled');
  return pictureMemory(style);
}

const neededBytes = (notices: readonly string[]) =>
  Number(/\((\d+) bytes\)/.exec(notices.join('\n'))?.[1]);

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

  test('stores a 758×758 photo cut to the panel without alpha, and the header counts what the validator counts', async () => {
    const screen = await newFace();

    await addPicture('maze.png', 758, 758);
    await expect.poll(elementIds, { timeout: COMPILE_MS }).toEqual(['background', 'maze']);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);
    expect(viewer.getState().loaded?.project?.style.at(-1)).toMatchObject({ format: 'rgb565' });
    await expect.poll(memoryOnScreen, { timeout: COMPILE_MS }).toBe(2 * PANEL_RGB565_BYTES);
    await expect
      .element(screen.getByText(/KiB of 800/))
      .toHaveTextContent(`${Math.round(memoryOnScreen() / KIB)} KiB of 800`);

    await addPicture('glass.png', 758, 758, SEE_THROUGH);
    await expect.poll(elementIds, { timeout: COMPILE_MS }).toEqual(['background', 'maze', 'glass']);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);
    const held = 2 * PANEL_RGB565_BYTES + PANEL_RGB565A_BYTES;
    await expect.poll(memoryOnScreen, { timeout: COMPILE_MS }).toBe(held);
    await expect
      .element(screen.getByText(/KiB of 800/))
      .toHaveTextContent(`${Math.round(held / KIB)} KiB of 800`);

    const project = viewer.getState().loaded?.project;
    await addPicture('frost.png', 758, 758, SEE_THROUGH);
    await expect
      .poll(() => neededBytes(viewer.getState().notices), { timeout: COMPILE_MS })
      .toBe(held + PANEL_RGB565A_BYTES);
    await expect
      .element(screen.getByRole('status'))
      .toHaveTextContent('frost.png not added, the face is unchanged:');
    expect(viewer.getState().loaded?.project).toBe(project);
    expect(viewer.getState().problems).toEqual([]);
    expect(await assetNames()).not.toContain('frost.png');
    await expect
      .element(screen.getByText(/KiB of 800/))
      .toHaveTextContent(`${Math.round(held / KIB)} KiB of 800`);
  });

  test('refuses a picture the face cannot hold, and the next picture still adds', async () => {
    const screen = await newFace();
    await addPicture('one.png', 256, 402, SEE_THROUGH);
    await expect.poll(widgetCount, { timeout: COMPILE_MS }).toBe(2);
    await expect.poll(isSettled, { timeout: COMPILE_MS }).toBe(true);

    await addPicture('two.png', 256, 402, SEE_THROUGH);
    await expect
      .poll(() => viewer.getState().notices.join('\n'), { timeout: COMPILE_MS })
      .toMatch(/pictures need \d+ KiB/);
    expect(viewer.getState().problems).toEqual([]);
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
