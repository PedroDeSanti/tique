import type { Project } from '@fit3/project';
import { afterAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';
import '@/ui/styles.css';

import { openPhosphor } from './phosphor';

const DESKTOP = { width: 1440, height: 900 };

/** PHOSPHOR STATUS's first appended layers, above the stock ones it reuses. */
const ADDED = new Set(['weekday', 'day_tens', 'day_units', 'month']);

const addedOrder = () =>
  viewer
    .getState()
    .loaded?.project?.style.map((element) => element.id)
    .filter((id) => ADDED.has(id));

async function savedOrder(folder: FileSystemDirectoryHandle) {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  const project: Project = JSON.parse(await file.text());
  return project.style.map((element) => element.id).filter((id) => ADDED.has(id));
}

afterAll(async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
});

describe('reordering layers', () => {
  test('drags a row above another, steps with Ctrl ] and the inspector, and undoes', async () => {
    await page.viewport(DESKTOP.width, DESKTOP.height);
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-reorder');
    const layers = screen.getByRole('list', { name: 'Layers' });
    const row = (name: string) => layers.getByRole('listitem').filter({ hasText: name });

    await userEvent.dragAndDrop(row('weekday'), row('day_units'), {
      targetPosition: { x: 40, y: 4 },
    });
    await expect.poll(addedOrder).toEqual(['day_tens', 'day_units', 'weekday', 'month']);
    await expect.poll(() => savedOrder(folder)).toEqual(addedOrder());

    await layers.getByRole('button', { name: /^9 weekday/ }).click();
    await userEvent.keyboard('{Control>}]{/Control}');
    await expect.poll(addedOrder).toEqual(['day_tens', 'day_units', 'month', 'weekday']);
    await expect.poll(() => viewer.getState().view.selected).toEqual([10]);

    const inspector = screen.getByRole('region', { name: 'Element' });
    await inspector.getByRole('button', { name: 'Send to back' }).click();
    await expect.poll(addedOrder).toEqual(['weekday', 'day_tens', 'day_units', 'month']);
    await expect.element(inspector.getByRole('button', { name: 'Send backward' })).toBeDisabled();

    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(addedOrder).toEqual(['day_tens', 'day_units', 'month', 'weekday']);
    await expect.poll(() => viewer.getState().view.selected).toEqual([10]);
  });

  test('refuses to drag a stock layer, and says why its order is fixed', async () => {
    await page.viewport(DESKTOP.width, DESKTOP.height);
    const screen = await render(<App />);
    await openPhosphor('phosphor-reorder-stock');
    const layers = screen.getByRole('list', { name: 'Layers' });
    const row = (name: string) => layers.getByRole('listitem').filter({ hasText: name });
    const dragStart = new DragEvent('dragstart', {
      bubbles: true,
      cancelable: true,
      dataTransfer: new DataTransfer(),
    });
    expect(row('hour_tens').element().dispatchEvent(dragStart)).toBe(false);

    await layers.getByRole('button', { name: /^1 hour_tens/ }).click();
    const inspector = screen.getByRole('region', { name: 'Element' });
    await expect
      .element(inspector)
      .toHaveTextContent('Layers from the stock face keep their order');
    await expect.element(inspector.getByRole('button', { name: 'Bring forward' })).toBeDisabled();
  });

  test('moves a layer with the inspector buttons on a phone', async () => {
    await page.viewport(390, 844);
    const screen = await render(<App />);
    await openPhosphor('phosphor-reorder-phone');
    await screen.getByRole('button', { name: 'Layers' }).click();
    const sheet = screen.getByRole('dialog', { name: 'Layers' });
    await sheet.getByRole('button', { name: /^7 weekday/ }).click();
    await sheet.getByRole('button', { name: 'Bring forward' }).click();
    await expect.poll(addedOrder).toEqual(['day_tens', 'weekday', 'day_units', 'month']);
    await sheet.getByRole('button', { name: 'Bring forward' }).click();
    await expect.poll(addedOrder).toEqual(['day_tens', 'day_units', 'weekday', 'month']);
    await sheet.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(addedOrder).toEqual(['day_tens', 'weekday', 'day_units', 'month']);
  });
});
