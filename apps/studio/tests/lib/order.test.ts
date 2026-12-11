import { styles } from '@fit3/format';
import type { Project } from '@fit3/project';
import { render } from '@fit3/render';
import { describe, expect, test } from 'vitest';

import { reordered, type Revision } from '@/lib/edit';
import { blockOf, placeAfter, placesFor, whyFixed } from '@/lib/order';
import { loadProject } from '@/lib/project';
import { createViewerStore, type Loaded } from '@/lib/viewer-store';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

/** PHOSPHOR STATUS reuses stock widgets 0–6 and appends the rest from 7, the weekday, on. */
const WEEKDAY = 7;
const DAY = [8, 9];

const stock = async (id: number) => {
  const bin = corpusFace(id);
  if (!bin) throw new Error(`no stock face ${id}`);
  return bin;
};

async function loadedPhosphor(): Promise<Loaded> {
  const compiled = await loadProject(nodeReader(PHOSPHOR), stock);
  return { source: { kind: 'bin', name: 'phosphor' }, ...compiled };
}

async function phosphor(): Promise<Revision> {
  const { project, face } = await loadProject(nodeReader(PHOSPHOR), stock);
  return { project, face };
}

/** `project` with the day digits in a group. */
const withDayGroup = (project: Project): Project => ({
  ...project,
  style: project.style.map((element, index) =>
    DAY.includes(index) ? { ...element, group: 'day' } : element
  ),
});

const widgets = (revision: Revision) => styles(revision.face)[0]?.widgets ?? [];

const ids = (revision: Revision) => revision.project.style.map((element) => element.id);

describe.skipIf(!corpusFace(69))('reordering layers', () => {
  test('moves an added layer up and down among the added ones, as far as they go', async () => {
    const { project } = await phosphor();
    const { style } = project;
    expect(placeAfter(style, [WEEKDAY], 'forward')).toBe(WEEKDAY + 1);
    expect(placeAfter(style, [WEEKDAY], 'front')).toBe(style.length - 1);
    expect(placeAfter(style, [WEEKDAY + 1], 'backward')).toBe(WEEKDAY);
    expect(placeAfter(style, [style.length - 1], 'back')).toBe(WEEKDAY);
    expect(whyFixed('style', style, [WEEKDAY])).toBeUndefined();
  });

  test('refuses to move a stock layer, or an added one below the stock ones', async () => {
    const { project } = await phosphor();
    const { style } = project;
    expect(placesFor(style, [1])).toEqual([1]);
    expect(placeAfter(style, [1], 'forward')).toBeUndefined();
    expect(placeAfter(style, [WEEKDAY], 'backward')).toBeUndefined();
    expect(placeAfter(style, [WEEKDAY], 'back')).toBeUndefined();
    expect(whyFixed('style', style, [1])).toMatch(/stock face keep their order/);
    expect(whyFixed('aod', project.aod, [0])).toMatch(/always-on display/);
    expect(whyFixed('style', style, [WEEKDAY, 10])).toMatch(/one layer or one group/);
  });

  test('moves a group as one, and steps a layer over a whole group, never into it', async () => {
    const { project } = await phosphor();
    const style = withDayGroup(project).style;
    expect(blockOf(style, [DAY[1] ?? 0])).toEqual(DAY);
    expect(placesFor(style, [WEEKDAY])).not.toContain(WEEKDAY + 1);
    expect(placeAfter(style, [WEEKDAY], 'forward')).toBe(WEEKDAY + 2);
    expect(placeAfter(style, DAY, 'backward')).toBe(WEEKDAY);
  });

  test('reorders the face with the project, so the render draws the new order', async () => {
    const before = await phosphor();
    const after = reordered(before, 'style', [WEEKDAY], WEEKDAY + 1);
    expect(ids(after).slice(WEEKDAY, WEEKDAY + 2)).toEqual(['day_tens', 'weekday']);
    expect(widgets(after)[WEEKDAY + 1]).toBe(widgets(before)[WEEKDAY]);
    expect(render(after.face).boxes[WEEKDAY + 1]).toEqual(render(before.face).boxes[WEEKDAY]);
    expect(reordered(before, 'style', [WEEKDAY], WEEKDAY)).toBe(before);
  });

  test('is one edit to undo, and the selection follows the layer both ways', async () => {
    const store = createViewerStore();
    store.getState().show(store.getState().begin(), await loadedPhosphor());
    store.getState().select([WEEKDAY]);
    store.getState().edit((revision) => reordered(revision, 'style', [WEEKDAY], WEEKDAY + 3));
    const shown = () => store.getState().loaded?.project?.style.map((element) => element.id);
    expect(shown()?.[WEEKDAY + 3]).toBe('weekday');
    expect(store.getState().view.selected).toEqual([WEEKDAY + 3]);
    expect(store.getState().history.past).toHaveLength(1);

    store.getState().undo();
    expect(shown()?.[WEEKDAY]).toBe('weekday');
    expect(store.getState().view.selected).toEqual([WEEKDAY]);
  });
});
