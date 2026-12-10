import { render as renderFace } from '@fit3/render';
import { afterEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { renderOptions } from '@/lib/viewer-store';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { canvasPixels, openPhosphor, readPhosphor, writeFile } from './phosphor';

const DONUT_PERIOD_MS = 83;

const donutFrame = () => Math.floor(viewer.getState().preview.elapsedMs / DONUT_PERIOD_MS);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long the first animation frames after opening a face may catch up on the time the load took. */
const STEADY_AFTER_LOAD_MS = 500;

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

    await pause(STEADY_AFTER_LOAD_MS);
    const [startFrame, startedAt] = [donutFrame(), performance.now()];
    await pause(3000);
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

  test('sets the time in a 24 h field and the date on a calendar', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-clock');
    const time = screen.getByRole('textbox', { name: 'Time' });
    await time.fill('21:07:09');
    await userEvent.keyboard('{Enter}');
    await expect.element(screen.getByTestId('clock')).toHaveTextContent('21:07:09');
    await time.fill('25:00');
    await userEvent.keyboard('{Enter}');
    await expect.element(time).toHaveValue('21:07:09');

    viewer.getState().setPreview({ date: '2026-12-09' });
    await screen.getByRole('button', { name: 'Date' }).click();
    await screen.getByRole('button', { name: /December 24th, 2026/ }).click();
    expect(viewer.getState().preview.date).toBe('2026-12-24');
  });
});
