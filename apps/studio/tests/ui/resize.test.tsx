import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Element as FaceElement, Project } from '@fit3/project';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { decodePng } from '@/lib/png';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { openPhosphor, panelElement, readPhosphor } from './phosphor';

const LOGO = 23;
const LOGO_PICTURE = 'weekday/0.png';
const LOGO_PLACE = { x: 100, y: 200 };
const TIME = [1, 2, 3, 4];

const COMMITTED = { timeout: 20_000 } as const;

/** Where panel pixel (`x`, `y`) sits on the page, relative to the panel. */
function onPanel(x: number, y: number) {
  const panel = panelElement().getBoundingClientRect();
  return {
    x: ((x + 0.5) * panel.width) / PANEL_WIDTH,
    y: ((y + 0.5) * panel.height) / PANEL_HEIGHT,
  };
}

async function savedProject(folder: FileSystemDirectoryHandle): Promise<Project> {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  return JSON.parse(await file.text());
}

async function savedElement(folder: FileSystemDirectoryHandle, index: number) {
  return (await savedProject(folder)).style[index];
}

async function sizeOf(folder: FileSystemDirectoryHandle, path: string) {
  const dirs = path.split('/');
  const name = dirs.pop() ?? '';
  const dir = await dirs.reduce(
    async (parent, part) => (await parent).getDirectoryHandle(part),
    folder.getDirectoryHandle('assets')
  );
  const file = await (await dir.getFileHandle(name)).getFile();
  const { width, height } = await decodePng(new Uint8Array(await file.arrayBuffer()));
  return { width, height };
}

const pictureOf = (element: FaceElement | undefined) =>
  element?.kind === 'image' ? element.image : undefined;

const withLogo = (project: Project): Project => ({
  ...project,
  style: [
    ...project.style,
    { kind: 'image', id: 'logo', ...LOGO_PLACE, image: LOGO_PICTURE, format: 'rgb565a' },
  ],
});

interface PagePoint {
  readonly clientX: number;
  readonly clientY: number;
}

/** Where the edge before panel pixel (`x`, `y`) is on the page. */
function pagePoint(x: number, y: number): PagePoint {
  const panel = panelElement().getBoundingClientRect();
  return {
    clientX: panel.left + (x * panel.width) / PANEL_WIDTH,
    clientY: panel.top + (y * panel.height) / PANEL_HEIGHT,
  };
}

function centreOf(element: Element): PagePoint {
  const box = element.getBoundingClientRect();
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
}

/** Sends `element` a pointer event of `type` at `at`, as one held-down primary pointer. */
function press(element: Element, type: string, at: PagePoint, init: PointerEventInit = {}) {
  element.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      isPrimary: true,
      button: 0,
      pointerType: 'mouse',
      ...at,
      ...init,
    })
  );
}

const COARSE = '(pointer: coarse)';

const pointer = { coarse: false };

beforeAll(() => {
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    const list = real(query);
    if (query === COARSE) Object.defineProperty(list, 'matches', { get: () => pointer.coarse });
    return list;
  });
});

afterEach(() => {
  pointer.coarse = false;
});

/** Drags `handle` to panel pixel (`x`, `y`). */
async function dragTo(handle: Locator, x: number, y: number) {
  await userEvent.dragAndDrop(handle, panelElement(), { targetPosition: onPanel(x, y) });
}

describe('resizing', () => {
  test('scales a picture by its handles: corners keep the aspect, Shift frees it, Alt scales from the centre', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-resize-logo', withLogo);
    const logo = await decodePng(await readPhosphor(`assets/${LOGO_PICTURE}`));
    const right = LOGO_PLACE.x + logo.width;
    const bottom = LOGO_PLACE.y + logo.height;
    await screen.getByRole('button', { name: /^23 logo/ }).click();
    const corner = screen.getByRole('button', { name: 'Resize bottom-right' });

    await dragTo(corner, right + logo.width - 1, bottom + logo.height / 2);
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .not.toBe(LOGO_PICTURE);
    const doubled = pictureOf(await savedElement(folder, LOGO)) ?? '';
    expect(await sizeOf(folder, doubled)).toEqual({
      width: logo.width * 2,
      height: logo.height * 2,
    });
    expect(await sizeOf(folder, LOGO_PICTURE)).toEqual({ width: logo.width, height: logo.height });

    await screen.getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .toBe(LOGO_PICTURE);

    await userEvent.keyboard('{Shift>}');
    await dragTo(corner, right + logo.width - 1, bottom - 1);
    await userEvent.keyboard('{/Shift}');
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .not.toBe(LOGO_PICTURE);
    expect(await sizeOf(folder, pictureOf(await savedElement(folder, LOGO)) ?? '')).toEqual({
      width: logo.width * 2,
      height: logo.height,
    });
    await screen.getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .toBe(LOGO_PICTURE);

    await userEvent.keyboard('{Alt>}');
    await dragTo(screen.getByRole('button', { name: 'Resize right' }), right + 4, bottom - 1);
    await userEvent.keyboard('{/Alt}');
    await expect
      .poll(() => savedElement(folder, LOGO), COMMITTED)
      .toMatchObject({ x: LOGO_PLACE.x - 5, y: LOGO_PLACE.y });
    expect(await sizeOf(folder, pictureOf(await savedElement(folder, LOGO)) ?? '')).toEqual({
      width: logo.width + 10,
      height: logo.height,
    });
  });

  test('Ctrl+T shows the readout; Esc cancels a drag and Enter commits it', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-resize-keys', withLogo);
    const logo = await decodePng(await readPhosphor(`assets/${LOGO_PICTURE}`));
    await screen.getByRole('button', { name: /^23 logo/ }).click();
    const corner = screen.getByRole('button', { name: 'Resize bottom-right' }).element();
    const farCorner = pagePoint(LOGO_PLACE.x + 2 * logo.width, LOGO_PLACE.y + 2 * logo.height);
    const readout = screen.getByLabelText('Transform');

    await userEvent.keyboard('{Control>}t{/Control}');
    await expect.element(readout).toHaveTextContent(`W ${logo.width} px 100%`);
    await userEvent.keyboard('{Control>}t{/Control}');
    await expect.element(readout).not.toBeInTheDocument();

    press(corner, 'pointerdown', centreOf(corner));
    press(corner, 'pointermove', farCorner);
    await expect.element(readout).toHaveTextContent(`W ${logo.width * 2} px 200%`);
    await userEvent.keyboard('{Escape}');
    press(corner, 'pointerup', farCorner);
    await expect.element(readout).not.toBeInTheDocument();
    await expect.element(screen.getByRole('region', { name: 'Element' })).toHaveTextContent('logo');
    expect(pictureOf(await savedElement(folder, LOGO))).toBe(LOGO_PICTURE);

    press(corner, 'pointerdown', centreOf(corner));
    press(corner, 'pointermove', farCorner);
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .not.toBe(LOGO_PICTURE);
    press(corner, 'pointerup', farCorner);
    await expect.element(readout).not.toBeInTheDocument();
    expect(await sizeOf(folder, pictureOf(await savedElement(folder, LOGO)) ?? '')).toEqual({
      width: logo.width * 2,
      height: logo.height * 2,
    });
  });

  test('takes a fingertip on a handle and resizes instead of panning', async () => {
    pointer.coarse = true;
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-resize-touch', withLogo);
    const logo = await decodePng(await readPhosphor(`assets/${LOGO_PICTURE}`));
    await screen.getByRole('button', { name: /^23 logo/ }).click();
    const corner = screen.getByRole('button', { name: 'Resize bottom-right' }).element();
    const hit = corner.getBoundingClientRect();
    expect(Math.min(hit.width, hit.height)).toBeGreaterThanOrEqual(44);
    const stage = screen.getByTestId('stage').element();
    const view = () => stage.firstElementChild?.getAttribute('style');
    const before = view();

    const touch = { pointerType: 'touch' };
    const farCorner = pagePoint(LOGO_PLACE.x + 2 * logo.width, LOGO_PLACE.y + 2 * logo.height);
    press(corner, 'pointerdown', centreOf(corner), touch);
    press(corner, 'pointermove', farCorner, touch);
    press(corner, 'pointerup', farCorner, touch);
    await expect
      .poll(async () => pictureOf(await savedElement(folder, LOGO)), COMMITTED)
      .not.toBe(LOGO_PICTURE);
    expect(view()).toBe(before);
  });

  test('refuses a resize the band cannot take in a plain notice, the face unchanged', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-resize-refused', (project) => ({
      ...project,
      style: [
        ...project.style,
        { kind: 'image', id: 'logo', x: 0, y: 200, image: LOGO_PICTURE, align: 'center' },
      ],
    }));
    await screen.getByRole('button', { name: /^23 logo/ }).click();
    await screen.getByRole('textbox', { name: 'W' }).fill('300');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(screen.getByRole('status'), COMMITTED)
      .toHaveTextContent('logo not resized, the face is unchanged:');
    expect(viewer.getState().problems).toEqual([]);
    expect(pictureOf(await savedElement(folder, LOGO))).toBe(LOGO_PICTURE);
  });

  test('scales the time group into the same new pictures for its four digits', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-resize-time', (project) => ({
      ...project,
      style: project.style.map((element, index) =>
        TIME.includes(index) ? { ...element, group: 'time' } : element
      ),
    }));
    const original = await decodePng(await readPhosphor('assets/time/0.png'));
    await screen
      .getByRole('list', { name: 'Layers' })
      .getByRole('button', { name: /^time 4 layers/ })
      .click();
    const panel = panelElement().getBoundingClientRect();
    const panelPixel = (at: PagePoint) => ({
      x: Math.round(((at.clientX - panel.left) / panel.width) * PANEL_WIDTH),
      y: Math.round(((at.clientY - panel.top) / panel.height) * PANEL_HEIGHT),
    });
    const handle = (name: string) => screen.getByRole('button', { name: `Resize ${name}` });
    const { x: left, y: top } = panelPixel(centreOf(handle('top-left').element()));
    const { x: right, y: bottom } = panelPixel(centreOf(handle('bottom-right').element()));
    await dragTo(
      screen.getByRole('button', { name: 'Resize bottom-right' }),
      left + (right - left) / 2 - 1,
      top + (bottom - top) / 2 - 1
    );

    const digitPictures = async () => {
      const style = (await savedProject(folder)).style;
      return TIME.map((index) => {
        const digit = style[index];
        return digit && 'images' in digit ? digit.images : [];
      });
    };
    await expect
      .poll(async () => (await digitPictures())[0]?.[0], COMMITTED)
      .not.toBe('time/0.png');
    const pictures = await digitPictures();
    const units = pictures[3] ?? [];
    for (const paths of pictures) expect(paths).toEqual(units.slice(0, paths.length));
    const sizes = await Promise.all(units.map((path) => sizeOf(folder, path)));
    expect(new Set(sizes.map(({ width, height }) => `${width}×${height}`)).size).toBe(1);
    expect(sizes[0]?.width).toBeLessThan(original.width * 0.6);
    expect(sizes[0]?.height).toBeLessThan(original.height * 0.6);
  });
});
