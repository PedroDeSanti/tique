import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test } from 'vitest';
import { userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { renderOptions } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { canvasPixels, openPhosphor } from './phosphor';

const DONUT = 22;
const BATTERY = 15;

/** Whether the canvas shows the face with only the layers `visible` keeps, with no layer outlined. */
function canvasShows(visible: (index: number) => boolean): boolean {
  viewer.getState().setView({ hoverLayer: undefined });
  const { loaded, preview, fonts } = viewer.getState();
  if (!loaded) throw new Error('nothing loaded');
  const expected = renderFace(loaded.face, {
    ...renderOptions(preview, fonts, new Date()),
    visible,
  });
  return canvasPixels().every((v, i) => v === expected.rgba[i]);
}

async function altClick(target: Locator) {
  await userEvent.keyboard('{Alt>}');
  await target.click();
  await userEvent.keyboard('{/Alt}');
}

const LONG_PRESS_HOLD_MS = 600;

/** A finger resting on `target` past the long-press time, then lifting with the click it makes. */
async function longPress(target: Element) {
  const touch = (type: string) =>
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch' })
    );
  touch('pointerdown');
  await new Promise((resolve) => setTimeout(resolve, LONG_PRESS_HOLD_MS));
  touch('pointerup');
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

afterEach(() => {
  viewer.getState().setPreview({ playing: true, elapsedMs: 0 });
});

describe('the layers panel', () => {
  test('shows a thumbnail per drawn layer, hides layers, and soloes one on an Alt-click of its eye', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-layers');
    viewer.getState().setPreview({ playing: false, elapsedMs: 0 });
    const project = viewer.getState().loaded?.project;
    const layers = screen.getByRole('list', { name: 'Layers' });
    await expect.element(layers).toHaveTextContent('donut');
    expect(layers.getByTestId('layer-thumbnail').elements().length).toBeGreaterThan(20);

    await screen.getByRole('button', { name: 'Hide battery' }).click();
    await expect.poll(() => canvasShows((i) => i !== BATTERY)).toBe(true);
    await expect.element(screen.getByRole('button', { name: 'Show battery' })).toBeVisible();

    const donutEye = screen.getByRole('button', { name: 'Hide donut' });
    await expect.element(donutEye).toHaveAccessibleDescription(/Alt-click or long-press/);
    await altClick(donutEye);
    await expect.poll(() => canvasShows((i) => i === DONUT)).toBe(true);
    await altClick(donutEye);
    await expect.poll(() => canvasShows((i) => i !== BATTERY)).toBe(true);

    await altClick(screen.getByRole('button', { name: 'Show battery' }));
    await expect.poll(() => canvasShows((i) => i === BATTERY)).toBe(true);

    expect(viewer.getState().loaded?.project).toBe(project);
  });

  test('soloes a layer on a long press of its eye, without hiding it', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-long-press');
    viewer.getState().setPreview({ playing: false, elapsedMs: 0 });
    const donutEye = screen.getByRole('button', { name: 'Hide donut' });
    await expect.element(donutEye).toBeVisible();

    await longPress(donutEye.element());
    await expect.poll(() => canvasShows((i) => i === DONUT)).toBe(true);
    await expect.element(donutEye).toHaveAttribute('aria-pressed', 'false');

    await longPress(donutEye.element());
    await expect.poll(() => canvasShows(() => true)).toBe(true);
    expect(viewer.getState().view.hiddenLayers.size).toBe(0);
  });
});
