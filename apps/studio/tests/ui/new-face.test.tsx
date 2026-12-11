import { aod, parse, styles, validate } from '@fit3/format';
import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { rememberFace, restoreLastFace } from '@/lib/last-face';
import { createViewerStore } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

/** A new face fetches its skeleton and compiles, and an export compiles it again. */
const COMPILE_MS = 15_000;

const DODGER_BLUE = [0x1e, 0x90, 0xff];

/** How far the band's 16-bit colour may round a channel. */
const RGB565_ROUNDING = 8;

const newFaceSource = () => {
  const source = viewer.getState().loaded?.source;
  return source?.kind === 'project' && source.inBrowser ? source : undefined;
};

const backgroundPicture = () => {
  const background = viewer.getState().loaded?.project?.style[0];
  return background?.kind === 'image' ? background.image : undefined;
};

function capturedDownloads(): Blob[] {
  const blobs: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    if (blob instanceof Blob) blobs.push(blob);
    return 'blob:captured';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return blobs;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a new face', () => {
  test('starts blank, takes a background colour and exports a .bin that draws it', async () => {
    const downloads = capturedDownloads();
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect.poll(newFaceSource, { timeout: COMPILE_MS }).toBeDefined();
    await expect.element(screen.getByTestId('title')).toHaveTextContent('New face');
    expect(viewer.getState().loaded?.project?.style.map((e) => e.id)).toEqual(['background']);

    await screen.getByRole('button', { name: /^0 background/ }).click();
    await screen.getByRole('button', { name: 'Colour' }).click();
    await screen.getByLabelText('Colour').fill('#1e90ff');
    await screen.getByRole('button', { name: 'Fill' }).click();
    await expect.poll(backgroundPicture).toBe('background-2.png');
    await expect.poll(() => viewer.getState().unsaved, { timeout: COMPILE_MS }).toBe(false);

    await screen.getByRole('button', { name: 'Export' }).click();
    await screen.getByRole('menuitem', { name: 'Bare .bin' }).click();
    await expect.poll(() => downloads.length, { timeout: COMPILE_MS }).toBe(1);
    const [download] = downloads;
    const bytes = new Uint8Array(await (download ?? new Blob()).arrayBuffer());

    expect(validate(bytes).filter((issue) => issue.severity === 'error')).toEqual([]);
    const face = parse(bytes);
    expect(styles(face)[0]?.widgets).toHaveLength(1);
    expect(aod(face)?.widgets.length).toBeGreaterThan(0);
    const { rgba } = renderFace(face);
    const centre = (200 * 256 + 128) * 4;
    const drawn = [...rgba.subarray(centre, centre + 3)];
    drawn.forEach((channel, i) =>
      expect(Math.abs(channel - (DODGER_BLUE[i] ?? 0))).toBeLessThanOrEqual(RGB565_ROUNDING)
    );
  });

  test('opens again after a reload', async () => {
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect.poll(newFaceSource, { timeout: COMPILE_MS }).toBeDefined();
    const { loaded } = viewer.getState();
    if (!loaded) throw new Error('the new face did not open');
    await rememberFace(loaded);

    const reloaded = createViewerStore();
    await restoreLastFace(reloaded);
    expect(reloaded.getState().loaded?.source).toMatchObject({ kind: 'project', inBrowser: true });
    expect(reloaded.getState().loaded?.project?.name).toBe('New face');
  });

  test('saves to a folder and opens it from there', async () => {
    const storage = await navigator.storage.getDirectory();
    await storage.removeEntry('saved-face', { recursive: true }).catch(() => undefined);
    const picked = await storage.getDirectoryHandle('saved-face', { create: true });
    vi.stubGlobal('showDirectoryPicker', async () => picked);
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect.poll(newFaceSource, { timeout: COMPILE_MS }).toBeDefined();

    await screen.getByRole('button', { name: 'Save to a folder' }).click();
    await expect
      .poll(() => viewer.getState().loaded?.source, { timeout: COMPILE_MS })
      .toMatchObject({ kind: 'project', name: 'saved-face', inBrowser: false });
    expect(viewer.getState().loaded?.project?.name).toBe('New face');
  });
});
