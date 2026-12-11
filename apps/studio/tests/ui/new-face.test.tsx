import { aod, parse, styles, validate } from '@fit3/format';
import { render as renderFace } from '@fit3/render';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { rememberFace, restoreLastFace } from '@/lib/last-face';
import { browserFaces } from '@/lib/new-face';
import { createViewerStore } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

const COMPILE_MS = 15_000;

const DODGER_BLUE = [0x1e, 0x90, 0xff];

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

const BROWSER_FACES = 'faces';

async function emptyFolder(name: string): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory();
  await storage.removeEntry(name, { recursive: true }).catch(() => undefined);
  return storage.getDirectoryHandle(name, { create: true });
}

async function writeText(folder: FileSystemDirectoryHandle, name: string, text: string) {
  const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await writer.write(text);
  await writer.close();
}

const folderNames = async (folder: FileSystemDirectoryHandle) => {
  const names: string[] = [];
  for await (const name of folder.keys()) names.push(name);
  return names.toSorted();
};

beforeEach(async () => {
  viewer.setState({ loaded: undefined });
  await emptyFolder(BROWSER_FACES);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await emptyFolder(BROWSER_FACES);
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

  test('saves into a new folder of the one picked, overwriting nothing, and drops its own copy', async () => {
    const picked = await emptyFolder('saved-face');
    const theirs = '{"keep": "me"}';
    await writeText(picked, 'face.json', theirs);
    await (
      await picked.getDirectoryHandle('new-face', { create: true })
    ).getFileHandle('x', {
      create: true,
    });
    vi.stubGlobal('showDirectoryPicker', async () => picked);
    const persist = vi.spyOn(navigator.storage, 'persist');
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect.poll(newFaceSource, { timeout: COMPILE_MS }).toBeDefined();
    expect(persist).toHaveBeenCalled();

    await screen.getByRole('button', { name: 'Save to a folder' }).click();
    await expect
      .poll(() => viewer.getState().loaded?.source, { timeout: COMPILE_MS })
      .toMatchObject({ kind: 'project', name: 'new-face-2', inBrowser: false });
    expect(viewer.getState().loaded?.project?.name).toBe('New face');
    expect(await (await (await picked.getFileHandle('face.json')).getFile()).text()).toBe(theirs);
    expect(await folderNames(picked)).toEqual(['face.json', 'new-face', 'new-face-2']);
    expect(await folderNames(await picked.getDirectoryHandle('new-face-2'))).toEqual([
      'assets',
      'face.json',
      'skeleton.bin',
    ]);
    await expect.poll(browserFaces).toEqual([]);
  });

  test('lists the faces kept in this browser, to open again or delete', async () => {
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect.poll(newFaceSource, { timeout: COMPILE_MS }).toBeDefined();
    await screen.getByRole('button', { name: 'Open stock face' }).first().click();
    const list = screen.getByRole('list', { name: 'Faces in this browser' });
    await list.getByRole('button', { name: 'New face new-face' }).click();
    await expect
      .poll(() => viewer.getState().loaded?.source)
      .toMatchObject({ kind: 'project', name: 'new-face', inBrowser: true });

    await screen.getByRole('button', { name: 'Open stock face' }).first().click();
    await list.getByRole('button', { name: 'Delete New face' }).click();
    expect(await browserFaces()).toHaveLength(1);
    await list.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(browserFaces).toEqual([]);
    await expect.element(list).not.toBeInTheDocument();
  });

  test('says so when every custom face id is taken', async () => {
    const faces = await emptyFolder(BROWSER_FACES);
    const faceIds = Array.from({ length: 50 }, (_, i) => 201 + i);
    await Promise.all(
      faceIds.map(async (faceId) => {
        const project = { format: 'fit3-face', version: 1, name: 'x', faceId, skeleton: 69 };
        const folder = await faces.getDirectoryHandle(`face-${faceId}`, { create: true });
        const kept = [{ kind: 'keep', id: 'kept', reuse: 0, type: 'Static' }];
        await writeText(
          folder,
          'face.json',
          JSON.stringify({ ...project, style: kept, aod: kept })
        );
      })
    );
    const screen = await render(<App />);
    await screen.getByRole('button', { name: 'New face' }).first().click();
    await expect
      .poll(() => viewer.getState().problems.join('\n'))
      .toMatch(/every custom face id \(201–250\) is taken/);
    await expect.element(screen.getByRole('alert')).toHaveTextContent(/under “In this browser”/);
    expect(await browserFaces()).toHaveLength(50);
  });
});
