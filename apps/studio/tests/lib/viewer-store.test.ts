import { describe, expect, test } from 'vitest';

import { openBin } from '@/lib/project';
import {
  clockOf,
  createViewerStore,
  DEFAULT_PREVIEW,
  fitZoom,
  renderOptions,
  shownStyle,
  type Loaded,
} from '@/lib/viewer-store';

import { corpusFace } from '../support';

const stock = corpusFace(69);

const loaded = (name: string): Loaded => {
  const bytes = stock ?? new Uint8Array();
  return {
    source: { kind: 'bin', name },
    ...openBin(bytes),
    bytes,
    project: undefined,
    warnings: [],
  };
};

describe('the viewer store', () => {
  test('starts empty with the default preview', () => {
    const s = createViewerStore().getState();
    expect(s.loaded).toBeUndefined();
    expect(s.preview).toEqual(DEFAULT_PREVIEW);
  });

  test('step moves the frame, never below 0, and pauses', () => {
    const store = createViewerStore();
    store.getState().step(1);
    store.getState().step(1);
    expect(store.getState().preview).toMatchObject({ frame: 2, playing: false });
    store.getState().step(-5);
    expect(store.getState().preview.frame).toBe(0);
  });

  test('setValues merges into the values', () => {
    const store = createViewerStore();
    store.getState().setValues({ hr: 140 });
    expect(store.getState().preview.values).toEqual({ ...DEFAULT_PREVIEW.values, hr: 140 });
  });

  test('fail keeps the face and begin marks it busy', () => {
    const store = createViewerStore();
    store.getState().begin();
    expect(store.getState().busy).toBe(true);
    store.getState().fail(['broken']);
    expect(store.getState()).toMatchObject({ busy: false, problems: ['broken'] });
  });

  test.skipIf(!stock)(
    'show clears problems; a new face restarts the animation, a reload does not',
    () => {
      const store = createViewerStore();
      store.getState().fail(['old']);
      store.getState().setPreview({ frame: 7 });
      store.getState().setView({ hoverLayer: 3 });
      store.getState().show(loaded('a.bin'));
      expect(store.getState()).toMatchObject({
        problems: [],
        preview: { frame: 0 },
        view: { hoverLayer: undefined },
      });
      store.getState().setPreview({ frame: 7 });
      store.getState().show(loaded('a.bin'));
      expect(store.getState().preview.frame).toBe(7);
      store.getState().show(loaded('b.bin'));
      expect(store.getState().preview.frame).toBe(0);
    }
  );

  test.skipIf(!stock)('shownStyle picks the AOD only when asked', () => {
    const { face } = loaded('a.bin');
    expect(shownStyle(face, { aod: false })?.path).toMatch(/style0\.bin$/);
    expect(shownStyle(face, { aod: true })?.path).toMatch(/aod\.bin$/);
  });
});

describe('renderOptions', () => {
  const now = new Date(2025, 0, 2, 3, 4, 5);

  test('uses the scrubbed time and date, the values and the steps goal', () => {
    const o = renderOptions(
      { ...DEFAULT_PREVIEW, seconds: 23 * 3600 + 59 * 60 + 30, frame: 4 },
      undefined,
      now
    );
    expect(o).toEqual({
      aod: false,
      time: '23:59:30',
      date: '2023-12-28',
      values: { hr: 89, steps: 3457, battery: 75, kcal: 120 },
      goals: { steps: 6000 },
      animFrame: 4,
    });
  });

  test('follows the clock in live mode', () => {
    const o = renderOptions({ ...DEFAULT_PREVIEW, live: true }, undefined, now);
    expect([o.time, o.date]).toEqual(['03:04:05', '2025-01-02']);
  });
});

describe('clockOf and fitZoom', () => {
  test('clockOf wraps around midnight', () => {
    expect(clockOf(0)).toBe('00:00:00');
    expect(clockOf(86399)).toBe('23:59:59');
    expect(clockOf(86400 + 61)).toBe('00:01:01');
  });

  test('fitZoom takes the largest zoom that fits the window', () => {
    expect(fitZoom(800)).toBe(1);
    expect(fitZoom(1000)).toBe(2);
    expect(fitZoom(1440)).toBe(3);
  });
});
