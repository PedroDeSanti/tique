import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Project } from '@fit3/project';
import { render as renderFace } from '@fit3/render';
import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { openPhosphor, panelElement } from './phosphor';

const TIME = [1, 2, 3, 4];

const withTimeGroup = (project: Project): Project => ({
  ...project,
  style: project.style.map((e, i) => (TIME.includes(i) ? { ...e, group: 'time' } : e)),
});

/** Where the middle of the layer at `index` sits on the page, relative to the panel. */
function middleOf(index: number) {
  const face = viewer.getState().loaded?.face;
  const box = face && renderFace(face).boxes[index];
  if (!box) throw new Error(`layer ${index} is not drawn`);
  const panel = panelElement().getBoundingClientRect();
  return {
    x: (((box.x1 + box.x2) / 2 + 0.5) * panel.width) / PANEL_WIDTH,
    y: (((box.y1 + box.y2) / 2 + 0.5) * panel.height) / PANEL_HEIGHT,
  };
}

const moved = (place: { x: number; y: number } | undefined) =>
  place && { x: place.x + 10, y: place.y + 5 };

async function savedProject(folder: FileSystemDirectoryHandle): Promise<Project> {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  return JSON.parse(await file.text());
}

async function timePlaces(folder: FileSystemDirectoryHandle) {
  const { style } = await savedProject(folder);
  return TIME.map((i) => {
    const element = style[i];
    return element && 'x' in element ? { x: element.x, y: element.y } : undefined;
  });
}

describe('layer groups', () => {
  test('fold in the layers list, open to show their members, and drag as one', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-groups', withTimeGroup);
    const layers = screen.getByRole('list', { name: 'Layers' });
    const hourTens = layers.getByRole('button', { name: /^1 hour_tens/ });
    const timeRow = layers.getByRole('button', { name: /^time 4 layers/ });
    await expect.element(timeRow).toBeVisible();
    await expect.element(timeRow.getByTestId('layer-thumbnail')).toBeVisible();
    await expect.element(hourTens).not.toBeInTheDocument();

    await screen.getByRole('button', { name: 'Open time' }).click();
    await expect.element(hourTens).toBeVisible();
    await screen.getByRole('button', { name: 'Fold time' }).click();
    await expect.element(hourTens).not.toBeInTheDocument();

    const before = await timePlaces(folder);
    const panel = screen.getByTestId('panel');
    const from = middleOf(1);
    const pixel = panelElement().getBoundingClientRect().width / PANEL_WIDTH;
    await userEvent.dragAndDrop(panel, panel, {
      sourcePosition: from,
      targetPosition: { x: from.x + 10 * pixel, y: from.y + 5 * pixel },
    });
    await expect.poll(() => viewer.getState().view.selected).toEqual(TIME);
    await expect.poll(() => timePlaces(folder)).toEqual(before.map(moved));
    await expect
      .element(screen.getByRole('region', { name: 'Element' }))
      .toHaveTextContent('time · 4 layers');

    await userEvent.dblClick(panel, { position: middleOf(2) });
    await expect.poll(() => viewer.getState().view.selected).toEqual([2]);

    await userEvent.keyboard('{Control>}{Shift>}g{/Shift}{/Control}');
    await expect
      .poll(async () => (await savedProject(folder)).style.some((e) => e.group))
      .toBe(false);
  });

  test('groups the selected layers with Ctrl+G and ungroups them with Ctrl+Shift+G', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-grouping');
    const layers = screen.getByRole('list', { name: 'Layers' });
    await layers.getByRole('button', { name: /^5 steps/ }).click();
    await userEvent.keyboard('{Shift>}');
    await layers.getByRole('button', { name: /^6 hr/ }).click();
    await userEvent.keyboard('{/Shift}');
    expect(viewer.getState().view.selected).toEqual([5, 6]);

    await userEvent.keyboard('{Control>}g{/Control}');
    await expect.element(layers.getByRole('button', { name: /^group 1 2 layers/ })).toBeVisible();
    await expect
      .poll(async () => (await savedProject(folder)).style.slice(5, 7).map((e) => e.group))
      .toEqual(['group 1', 'group 1']);

    await userEvent.keyboard('{Control>}{Shift>}g{/Shift}{/Control}');
    await expect
      .poll(async () => (await savedProject(folder)).style.some((e) => e.group))
      .toBe(false);
  });
});
