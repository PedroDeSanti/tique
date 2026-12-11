import { describe, expect, test } from 'vitest';

import { openBin } from '@/lib/project';
import {
  clockOf,
  createViewerStore,
  DEFAULT_PREVIEW,
  isLayerShown,
  parseClock,
  renderOptions,
  shownStyle,
  type Loaded,
} from '@/lib/viewer-store';

import { corpusFace } from '../support';

const stock = corpusFace(69);

const loaded = (name: string): Loaded => ({
  source: { kind: 'bin', name },
  face: { version: 4, headerReserved: new Uint8Array(14), entries: [] },
  issues: [],
  bytes: new Uint8Array(),
  project: undefined,
  warnings: [],
});

describe('the viewer store', () => {
  test('starts empty with the default preview', () => {
    const s = createViewerStore().getState();
    expect(s.loaded).toBeUndefined();
    expect(s.preview).toEqual(DEFAULT_PREVIEW);
  });

  test('step moves the animations, never before the start, and pauses them', () => {
    const store = createViewerStore();
    store.getState().step(83);
    store.getState().step(83);
    expect(store.getState().preview).toMatchObject({ elapsedMs: 166, playing: false });
    store.getState().step(-500);
    expect(store.getState().preview.elapsedMs).toBe(0);
  });

  test('setValues merges into the values', () => {
    const store = createViewerStore();
    store.getState().setValues({ hr: 140 });
    expect(store.getState().preview.values).toEqual({ ...DEFAULT_PREVIEW.values, hr: 140 });
  });

  test('fail keeps the face and begin marks it busy', () => {
    const store = createViewerStore();
    const request = store.getState().begin();
    expect(store.getState().busy).toBe(true);
    store.getState().fail(request, ['broken']);
    expect(store.getState()).toMatchObject({ busy: false, problems: ['broken'] });
  });

  test('a later open drops what an earlier one shows or fails', () => {
    const store = createViewerStore();
    const earlier = store.getState().begin();
    const later = store.getState().begin();
    store.getState().show(later, loaded('later.bin'));
    store.getState().show(earlier, loaded('earlier.bin'));
    store.getState().fail(earlier, ['too late']);
    store.getState().reload(earlier, loaded('earlier.bin'));
    expect(store.getState()).toMatchObject({
      problems: [],
      loaded: { source: { name: 'later.bin' } },
    });
  });

  test('show clears problems and restarts the animation; reload keeps it playing', () => {
    const store = createViewerStore();
    const request = store.getState().begin();
    store.getState().fail(request, ['old']);
    store.getState().setPreview({ elapsedMs: 700 });
    store.getState().setView({ hoverLayer: 3 });
    store.getState().show(request, loaded('a.bin'));
    expect(store.getState()).toMatchObject({
      problems: [],
      preview: { elapsedMs: 0 },
      view: { hoverLayer: undefined },
    });
    store.getState().setPreview({ elapsedMs: 700 });
    store.getState().reload(request, loaded('a.bin'));
    expect(store.getState().preview.elapsedMs).toBe(700);
  });

  test.skipIf(!stock)('shownStyle picks the AOD only when asked', () => {
    const { face } = openBin(stock ?? new Uint8Array());
    expect(shownStyle(face, { aod: false })?.path).toMatch(/style0\.bin$/);
    expect(shownStyle(face, { aod: true })?.path).toMatch(/aod\.bin$/);
  });
});

describe('layer visibility', () => {
  test('hides and soloes layers in the view only, and forgets them with a new face or style', () => {
    const store = createViewerStore();
    const request = store.getState().begin();
    store.getState().show(request, loaded('a.bin'));
    const before = store.getState().loaded;
    store.getState().toggleHidden(2);
    store.getState().toggleHidden(4);
    store.getState().toggleHidden(4);
    store.getState().setHidden([5, 6], true);
    store.getState().setHidden([6], false);
    expect([...store.getState().view.hiddenLayers]).toEqual([2, 5]);
    store.getState().setHidden([5], false);
    expect([...store.getState().view.hiddenLayers]).toEqual([2]);
    expect([0, 1, 2].map((i) => isLayerShown(store.getState().view, i))).toEqual([
      true,
      true,
      false,
    ]);

    store.getState().toggleSolo(1);
    expect([0, 1, 2].map((i) => isLayerShown(store.getState().view, i))).toEqual([
      false,
      true,
      false,
    ]);
    store.getState().toggleSolo(1);
    expect(store.getState().view.soloLayer).toBeUndefined();
    expect(store.getState().loaded).toBe(before);

    store.getState().toggleSolo(3);
    store.getState().setPreview({ aod: true });
    expect(store.getState().view).toMatchObject({ soloLayer: undefined, hiddenLayers: new Set() });
  });

  test('renderOptions passes visibility to render only when a layer is left out', () => {
    const now = new Date();
    const everything = renderOptions(DEFAULT_PREVIEW, undefined, now);
    expect(everything.visible).toBeUndefined();
    const soloed = renderOptions(DEFAULT_PREVIEW, undefined, now, {
      hiddenLayers: new Set(),
      soloLayer: 5,
    });
    expect([4, 5].map((i) => soloed.visible?.(i))).toEqual([false, true]);
  });
});

describe('renderOptions', () => {
  const now = new Date(2025, 0, 2, 3, 4, 5);

  test('uses the scrubbed time and date, the values and the steps goal', () => {
    const o = renderOptions(
      { ...DEFAULT_PREVIEW, seconds: 23 * 3600 + 59 * 60 + 30, elapsedMs: 4 },
      undefined,
      now
    );
    expect(o).toEqual({
      aod: false,
      time: '23:59:30',
      date: '2023-12-28',
      values: { hr: 89, steps: 3457, battery: 75, kcal: 120 },
      goals: { steps: 6000 },
      elapsedMs: 4,
    });
  });

  test('follows the clock in live mode', () => {
    const o = renderOptions({ ...DEFAULT_PREVIEW, live: true }, undefined, now);
    expect([o.time, o.date]).toEqual(['03:04:05', '2025-01-02']);
  });
});

describe('clockOf and parseClock', () => {
  test('parseClock reads 24 h times and rejects anything else', () => {
    expect(parseClock('23:59:30')).toBe(86370);
    expect(parseClock(' 7:05 ')).toBe(7 * 3600 + 5 * 60);
    expect(['24:00', '12:60', '1:2', '9:00 pm', ''].map(parseClock)).toEqual(
      Array(5).fill(undefined)
    );
  });

  test('clockOf wraps around midnight', () => {
    expect(clockOf(0)).toBe('00:00:00');
    expect(clockOf(86399)).toBe('23:59:59');
    expect(clockOf(86400 + 61)).toBe('00:01:01');
  });
});
