import { render } from '@fit3/render';
import { describe, expect, test } from 'vitest';

import { styles, type RgbaImage } from '@fit3/format';

import {
  moved,
  removed,
  sameProject,
  withPicture,
  withPictures,
  withRotation,
  withSource,
  type Revision,
} from '@/lib/edit';
import { claimName } from '@/lib/names';
import { loadProject } from '@/lib/project';
import { createViewerStore, type Loaded } from '@/lib/viewer-store';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

/** A 2×1 picture whose two pixels have alphas `first` and `second`. */
const pixels = (first: number, second: number): RgbaImage => ({
  width: 2,
  height: 1,
  data: new Uint8ClampedArray([9, 9, 9, first, 9, 9, 9, second]),
});

const HOUR_TENS = 1;

const stock = async (id: number) => {
  const bin = corpusFace(id);
  if (!bin) throw new Error(`no stock face ${id}`);
  return bin;
};

async function phosphor(): Promise<Loaded> {
  const compiled = await loadProject(nodeReader(PHOSPHOR), stock);
  return { source: { kind: 'bin', name: 'phosphor' }, ...compiled };
}

function revisionOf({ project, face }: Loaded): Revision {
  if (!project) throw new Error('not a project');
  return { project, face };
}

const boxOf = (revision: Revision, index: number) => render(revision.face).boxes[index];

describe.skipIf(!corpusFace(69))('moving an element', () => {
  test('moves it in the project and its widget in the face, so the render follows', async () => {
    const before = revisionOf(await phosphor());
    const after = moved(before, 'style', [HOUR_TENS], { dx: 3, dy: -2 });

    expect(after.project.style[HOUR_TENS]).toMatchObject({ x: 3, y: 32 });
    expect(before.project.style[HOUR_TENS]).toMatchObject({ x: 0, y: 34 });
    const [was, now] = [boxOf(before, HOUR_TENS), boxOf(after, HOUR_TENS)];
    expect(now).toEqual({
      x1: (was?.x1 ?? 0) + 3,
      y1: (was?.y1 ?? 0) - 2,
      x2: (was?.x2 ?? 0) + 3,
      y2: (was?.y2 ?? 0) - 2,
    });
    expect(moved(before, 'style', [999], { dx: 1, dy: 1 })).toBe(before);
  });

  test('moves several elements as one revision', async () => {
    const before = revisionOf(await phosphor());
    const time = [1, 2, 3, 4];
    const after = moved(before, 'style', time, { dx: 2, dy: 1 });
    for (const index of time) {
      const [was, now] = [boxOf(before, index), boxOf(after, index)];
      expect(now?.x1).toBe((was?.x1 ?? 0) + 2);
      expect(now?.y1).toBe((was?.y1 ?? 0) + 1);
    }
    expect(after.project.style[5]).toBe(before.project.style[5]);
    expect(moved(before, 'style', [], { dx: 2, dy: 1 })).toBe(before);
  });

  test('can be undone and redone, and a recompile of an older edit does not replace it', async () => {
    const store = createViewerStore();
    const first = await phosphor();
    store.getState().show(store.getState().begin(), first);
    const step = () => {
      const { loaded } = store.getState();
      if (!loaded) throw new Error('nothing loaded');
      store.getState().edit((revision) => moved(revision, 'style', [HOUR_TENS], { dx: 1, dy: 0 }));
    };
    const x = () => store.getState().loaded?.project?.style[HOUR_TENS];

    step();
    step();
    expect(x()).toMatchObject({ x: 2 });
    expect(store.getState().unsaved).toBe(true);

    const staleRecompile = { ...first, project: store.getState().history.past[1]?.project };
    store.getState().reload(store.getState().request, staleRecompile);
    expect(x()).toMatchObject({ x: 2 });

    store.getState().undo();
    store.getState().undo();
    expect(x()).toMatchObject({ x: 0 });
    store.getState().redo();
    expect(x()).toMatchObject({ x: 1 });

    const current = store.getState().loaded?.project;
    if (!current) throw new Error('nothing loaded');
    store.getState().saved(current);
    expect(store.getState().unsaved).toBe(false);
    expect(sameProject(store.getState().loaded?.project, current)).toBe(true);
  });

  test('drops the resize being dragged and the last notices, and so do undo and redo', async () => {
    const store = createViewerStore();
    store.getState().show(store.getState().begin(), await phosphor());
    const box = { x1: 0, y1: 0, x2: 9, y2: 9 };
    const dragging = () => {
      store.getState().notify(['scaled to fit']);
      store.getState().setView({ transform: { from: box, to: box, boxes: [], committing: true } });
    };

    dragging();
    store.getState().edit((revision) => moved(revision, 'style', [HOUR_TENS], { dx: 1, dy: 0 }));
    expect(store.getState().view.transform).toBeUndefined();
    expect(store.getState().notices).toEqual([]);
    dragging();
    store.getState().undo();
    expect(store.getState().notices).toEqual([]);
    store.getState().notify(['scaled to fit']);
    store.getState().redo();
    expect(store.getState().notices).toEqual([]);
  });

  test('takes edits made elsewhere again after a save fails', async () => {
    const store = createViewerStore();
    const first = await phosphor();
    store.getState().show(store.getState().begin(), first);
    store.getState().edit((revision) => moved(revision, 'style', [HOUR_TENS], { dx: 1, dy: 0 }));
    store.getState().saveFailed(store.getState().request, ['saving: denied']);

    expect(store.getState().problems).toEqual(['saving: denied']);
    const elsewhere = moved(revisionOf(first), 'style', [HOUR_TENS], { dx: 0, dy: 5 });
    store.getState().reload(store.getState().request, { ...first, ...elsewhere });
    expect(store.getState().loaded?.project?.style[HOUR_TENS]).toMatchObject({ x: 0, y: 39 });
  });
});

describe.skipIf(!corpusFace(69))('changing what an element is', () => {
  const BATTERY = 15;

  test('removes a style element from the project and its widget from the face', async () => {
    const before = revisionOf(await phosphor());
    const after = removed(before, [BATTERY]);

    expect(after.project.style.map((e) => e.id)).not.toContain('battery');
    expect(after.project.style).toHaveLength(before.project.style.length - 1);
    expect(styles(after.face)[0]?.widgets).toHaveLength(before.project.style.length - 1);
    expect(removed(before, [999])).toBe(before);
    expect(removed(before, [1, 2]).project.style.map((e) => e.id)).not.toContain('hour_units');
  });

  test('sets the data source and the pictures in the project only', async () => {
    const before = revisionOf(await phosphor());
    const sourced = withSource(before, 'style', BATTERY, 29);
    const pictured = withPictures(before, 'style', 0, ['new-bg.png']);

    expect(sourced.project.style[BATTERY]).toMatchObject({ source: 'Steps' });
    expect(sourced.face).toBe(before.face);
    expect([sourced.faceBehind, pictured.faceBehind]).toEqual([true, true]);
    expect(pictured.project.style[0]).toMatchObject({ image: 'new-bg.png' });
    expect(withSource(before, 'style', 0, 29).project.style[0]).not.toHaveProperty('source');
  });

  test('turns a text in place, keeping the widget it reuses', async () => {
    const before = revisionOf(await phosphor());
    const turned = withRotation(before, 'style', 5, 30);

    expect(turned.project.style[5]).toMatchObject({ rotation: 30, reuse: 10 });
    expect(withRotation(turned, 'style', 5, 0).project.style[5]).not.toHaveProperty('rotation');
  });

  test('turns a picture, letting go of the source a held Hand cannot carry', async () => {
    const before = revisionOf(await phosphor());
    const sourced = withSource(before, 'style', 0, 29);
    const turned = withRotation(sourced, 'style', 0, 45).project.style[0];

    expect(turned).toMatchObject({ kind: 'image', rotation: 45, reuse: 0 });
    expect(turned).not.toHaveProperty('source');
  });

  test('adds a picture on top of the style under an id of its own', async () => {
    const before = revisionOf(await phosphor());
    const after = withPicture(before, 'BG.png', pixels(255, 0));
    expect(after.project.style.at(-1)).toEqual({
      kind: 'image',
      id: 'BG-2',
      x: 0,
      y: 0,
      image: 'BG.png',
      format: 'rgb565a',
    });
    expect(after.faceBehind).toBe(true);
  });

  test('stores an added picture with no see-through pixel without an alpha byte', async () => {
    const before = revisionOf(await phosphor());
    const added = (picture: RgbaImage) =>
      withPicture(before, 'photo.png', picture).project.style.at(-1);
    expect(added(pixels(255, 255))).toMatchObject({ format: 'rgb565' });
    expect(added(pixels(255, 128))).toMatchObject({ format: 'rgb565a' });
  });
});

describe('claiming a free name', () => {
  test('numbers a taken name before its extension and keeps what it gave', () => {
    const taken = new Set(['bg.png', 'bg-2.png', 'battery']);
    expect(claimName(taken, 'BG.png')).toBe('BG-3.png');
    expect(claimName(taken, 'bg.png')).toBe('bg-4.png');
    expect(claimName(taken, 'battery')).toBe('battery-2');
    expect(claimName(taken, 'new.png')).toBe('new.png');
  });
});
