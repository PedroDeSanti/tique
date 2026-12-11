import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Project } from '@fit3/project';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import '@/ui/styles.css';

import { viewer } from '@/ui/viewer';

import { openPhosphor, panelElement } from './phosphor';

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

const menuKeys = () => document.querySelectorAll('[data-slot="dropdown-menu-shortcut"]').length;

describe('the zoom menu', () => {
  test('shows each zoom key with a mouse', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-menu-keys');
    await screen.getByTestId('zoom').click();
    await expect.element(screen.getByRole('menuitem', { name: '100%' })).toBeVisible();
    expect(menuKeys()).toBe(8);
  });

  test('shows no keys on a touch screen', async () => {
    pointer.coarse = true;
    const screen = await render(<App />);
    await openPhosphor('phosphor-menu-no-keys');
    await screen.getByTestId('zoom').click();
    await expect.element(screen.getByRole('menuitem', { name: '100%' })).toBeVisible();
    expect(menuKeys()).toBe(0);
  });
});

const BATTERY = 15;

async function batteryPlace(folder: FileSystemDirectoryHandle) {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  const project: Project = JSON.parse(await file.text());
  const battery = project.style[BATTERY];
  return battery && 'x' in battery ? { x: battery.x, y: battery.y } : undefined;
}

/** Where panel pixel (`x`, `y`) sits on the page. */
function onPage(x: number, y: number) {
  const panel = panelElement().getBoundingClientRect();
  return {
    clientX: panel.left + ((x + 0.5) * panel.width) / PANEL_WIDTH,
    clientY: panel.top + ((y + 0.5) * panel.height) / PANEL_HEIGHT,
  };
}

/** Finger `pointerId` doing `type` over panel pixel (`x`, `y`). */
function finger(type: string, pointerId: number, x: number, y: number) {
  panelElement().dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: 'touch',
      button: 0,
      ...onPage(x, y),
    })
  );
}

const stageView = () =>
  document.querySelector('[data-testid="stage"]')?.firstElementChild?.getAttribute('style');

describe('one finger edits, two fingers pan', () => {
  test('a one-finger drag moves the element under it', async () => {
    pointer.coarse = true;
    await render(<App />);
    const folder = await openPhosphor('phosphor-finger-move');
    const before = stageView();
    finger('pointerdown', 1, 182, 360);
    finger('pointermove', 1, 202, 370);
    finger('pointerup', 1, 202, 370);
    await expect.poll(() => batteryPlace(folder)).toEqual({ x: 196, y: 356 });
    expect(stageView()).toBe(before);
  });

  test('a two-finger drag pans the stage and moves no element', async () => {
    pointer.coarse = true;
    await render(<App />);
    const folder = await openPhosphor('phosphor-finger-pan');
    const before = stageView();
    finger('pointerdown', 1, 182, 360);
    finger('pointerdown', 2, 120, 200);
    finger('pointermove', 1, 202, 370);
    finger('pointermove', 2, 140, 210);
    expect(viewer.getState().view.drag).toBeUndefined();
    finger('pointerup', 1, 202, 370);
    finger('pointerup', 2, 140, 210);
    await expect.poll(stageView).not.toBe(before);
    expect(viewer.getState().history.past).toHaveLength(0);
    expect(await batteryPlace(folder)).toEqual({ x: 176, y: 346 });
  });
});
