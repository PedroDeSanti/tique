import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Project } from '@fit3/project';
import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';

import { openPhosphor, panelElement } from './phosphor';

const BATTERY = 15;

/** Where panel pixel (`x`, `y`) sits on the page, relative to the panel. */
function onPanel(x: number, y: number) {
  const panel = panelElement().getBoundingClientRect();
  return {
    x: ((x + 0.5) * panel.width) / PANEL_WIDTH,
    y: ((y + 0.5) * panel.height) / PANEL_HEIGHT,
  };
}

async function batteryPlace(folder: FileSystemDirectoryHandle) {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  const project: Project = JSON.parse(await file.text());
  const battery = project.style[BATTERY];
  return battery && 'x' in battery ? { x: battery.x, y: battery.y } : undefined;
}

describe('the editor', () => {
  test('moves the selected layer, saves it to face.json and undoes the move', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-move');
    await screen.getByRole('button', { name: /^15 battery/ }).click();
    await expect
      .element(screen.getByRole('region', { name: 'Element' }))
      .toHaveTextContent('battery');

    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}{ArrowUp}');
    await expect.poll(() => batteryPlace(folder)).toEqual({ x: 186, y: 345 });

    const x = screen.getByRole('textbox', { name: 'X' });
    await expect.element(x).toHaveValue('186');
    await x.fill('100');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => batteryPlace(folder)).toEqual({ x: 100, y: 345 });

    await screen.getByRole('button', { name: 'Undo' }).click();
    await screen.getByRole('button', { name: 'Undo' }).click();
    await screen.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => batteryPlace(folder)).toEqual({ x: 176, y: 346 });
    await expect.element(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  test('drags a layer with the mouse in whole panel pixels', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-drag');
    const panel = screen.getByTestId('panel');
    await expect.element(panel).toBeVisible();
    await userEvent.dragAndDrop(panel, panel, {
      sourcePosition: onPanel(182, 360),
      targetPosition: onPanel(202, 370),
    });
    await expect.poll(() => batteryPlace(folder)).toEqual({ x: 196, y: 356 });
    await expect
      .element(screen.getByRole('region', { name: 'Element' }))
      .toHaveTextContent('battery');
  });
});
