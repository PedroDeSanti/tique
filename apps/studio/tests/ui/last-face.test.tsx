import { describe, expect, test } from 'vitest';

import { rememberFace, restoreLastFace } from '@/lib/last-face';
import { showBin } from '@/lib/open';
import { createViewerStore } from '@/lib/viewer-store';
import { viewer } from '@/ui/viewer';

import { openPhosphor } from './phosphor';

async function phosphorOnScreen() {
  await openPhosphor('phosphor-last-face');
  const { loaded } = viewer.getState();
  if (!loaded) throw new Error('PHOSPHOR STATUS did not open');
  return loaded;
}

describe('the last face', () => {
  test('opens its project folder again after a reload', async () => {
    await rememberFace(await phosphorOnScreen());

    const reloaded = createViewerStore();
    await restoreLastFace(reloaded);
    expect(reloaded.getState().loaded?.source).toMatchObject({
      kind: 'project',
      name: 'phosphor-last-face',
    });
  });

  test('opens a .bin again from its bytes', async () => {
    const { bytes } = await phosphorOnScreen();
    const before = createViewerStore();
    showBin(before, { kind: 'bin', name: 'status.bin' }, bytes);
    const loaded = before.getState().loaded;
    if (!loaded) throw new Error('the .bin did not open');
    await rememberFace(loaded);

    const reloaded = createViewerStore();
    await restoreLastFace(reloaded);
    expect(reloaded.getState().loaded?.source).toEqual({ kind: 'bin', name: 'status.bin' });
    expect(reloaded.getState().loaded?.bytes).toEqual(bytes);
  });

  test('gives way to a face the user began opening meanwhile', async () => {
    await rememberFace(await phosphorOnScreen());

    const reloaded = createViewerStore();
    reloaded.getState().begin();
    await restoreLastFace(reloaded);
    expect(reloaded.getState().loaded).toBeUndefined();
  });
});
