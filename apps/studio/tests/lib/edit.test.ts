import { render } from '@fit3/render';
import { describe, expect, test } from 'vitest';

import { moved, movedFace, sameProject, type Revision } from '@/lib/edit';
import { loadProject } from '@/lib/project';
import { createViewerStore, type Loaded } from '@/lib/viewer-store';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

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
    const after = moved(before, 'style', HOUR_TENS, { dx: 3, dy: -2 });

    expect(after.project.style[HOUR_TENS]).toMatchObject({ x: 3, y: 32 });
    expect(before.project.style[HOUR_TENS]).toMatchObject({ x: 0, y: 34 });
    const [was, now] = [boxOf(before, HOUR_TENS), boxOf(after, HOUR_TENS)];
    expect(now).toEqual({
      x1: (was?.x1 ?? 0) + 3,
      y1: (was?.y1 ?? 0) - 2,
      x2: (was?.x2 ?? 0) + 3,
      y2: (was?.y2 ?? 0) - 2,
    });
    expect(movedFace(before.face, 'style', 999, { dx: 1, dy: 1 })).toBe(before.face);
  });

  test('can be undone and redone, and a recompile of an older edit does not replace it', async () => {
    const store = createViewerStore();
    const first = await phosphor();
    store.getState().show(store.getState().begin(), first);
    const step = () => {
      const { loaded } = store.getState();
      if (!loaded) throw new Error('nothing loaded');
      store.getState().edit(moved(revisionOf(loaded), 'style', HOUR_TENS, { dx: 1, dy: 0 }));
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

  test('takes edits made elsewhere again after a save fails', async () => {
    const store = createViewerStore();
    const first = await phosphor();
    store.getState().show(store.getState().begin(), first);
    store.getState().edit(moved(revisionOf(first), 'style', HOUR_TENS, { dx: 1, dy: 0 }));
    store.getState().saveFailed(store.getState().request, ['saving: denied']);

    expect(store.getState().problems).toEqual(['saving: denied']);
    const elsewhere = moved(revisionOf(first), 'style', HOUR_TENS, { dx: 0, dy: 5 });
    store.getState().reload(store.getState().request, { ...first, ...elsewhere });
    expect(store.getState().loaded?.project?.style[HOUR_TENS]).toMatchObject({ x: 0, y: 39 });
  });
});
