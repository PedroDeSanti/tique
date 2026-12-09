import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { renderOptions } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { canvasPixels, openPhosphor } from './phosphor';

const DONUT = 22;
const BATTERY = 15;

/** Whether the canvas shows the face with only the layers `visible` keeps. */
function canvasShows(visible: (index: number) => boolean): boolean {
  const { loaded, preview, fonts } = viewer.getState();
  if (!loaded) throw new Error('nothing loaded');
  const expected = renderFace(loaded.face, {
    ...renderOptions(preview, fonts, new Date()),
    visible,
  });
  return canvasPixels().every((v, i) => v === expected.rgba[i]);
}

afterEach(() => {
  viewer.getState().setPreview({ playing: true, elapsedMs: 0 });
});

describe('the layers panel', () => {
  test('shows a thumbnail per drawn layer, and hides and soloes layers in the view only', async () => {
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

    await screen.getByRole('button', { name: 'Solo donut' }).click();
    await expect.poll(() => canvasShows((i) => i === DONUT)).toBe(true);

    await screen.getByRole('button', { name: 'Solo donut' }).click();
    await expect.poll(() => canvasShows((i) => i !== BATTERY)).toBe(true);

    await userEvent.keyboard('{Alt>}');
    await screen.getByRole('button', { name: 'Show battery' }).click();
    await userEvent.keyboard('{/Alt}');
    await expect.poll(() => canvasShows((i) => i === BATTERY)).toBe(true);

    expect(viewer.getState().loaded?.project).toBe(project);
  });
});
