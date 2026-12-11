import { WidgetType, type AnimationWidget, type StyleEntry } from '@fit3/format';
import { render } from '@fit3/render';
import { describe, expect, test } from 'vitest';

import { boxSize, keepsSelection, layersOf, leadAnimation, playingAnimations } from '@/lib/layers';
import { loadProject, openBin } from '@/lib/project';
import { shownStyle } from '@/lib/viewer-store';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

const stock = corpusFace(69);

const animation = (globalIndex: number, periodMs: number, frames: number): AnimationWidget => ({
  type: WidgetType.Animation,
  source: 0,
  globalIndex,
  x: 0,
  y: 0,
  mode: 0,
  repeat: 0,
  periodMs,
  frames: Array.from({ length: frames }, () => 0),
});

const ruleAndAnimations: StyleEntry = {
  kind: 'style',
  path: './x/style0.bin',
  fontCount: 0,
  fontWordRest: 0,
  images: [],
  widgets: [
    {
      type: WidgetType.Rule,
      source: 0,
      globalIndex: 0,
      x1: 0,
      y1: 0,
      x2: 9,
      y2: 0,
      color: -1,
      thickness: 2,
      rounded: 0,
    },
    animation(1, 50, 2),
    animation(2, 0, 3),
    animation(3, 90, 3),
  ],
};

describe('layersOf', () => {
  test('boxes each layer as render did and leaves a Rule unboxed', () => {
    const drawn = { x1: 0, y1: 0, x2: 3, y2: 3 };
    const layers = layersOf(ruleAndAnimations, [null, drawn, drawn, drawn], ['rule']);
    expect(layers[0]).toMatchObject({ index: 0, type: 'Rule', id: 'rule', box: null });
    expect(layers[1]?.box).toEqual(drawn);
    expect(boxSize(drawn)).toEqual({ width: 4, height: 4 });
  });

  test.skipIf(!stock)('lists a stock face in draw order, boxed where render drew it', () => {
    const { face } = openBin(stock ?? new Uint8Array());
    const style = shownStyle(face, { aod: false });
    const layers = style ? layersOf(style, render(face).boxes) : [];
    expect(layers.map((l) => l.index)).toEqual(layers.map((_, i) => i));
    expect(layers[0]).toMatchObject({
      type: 'Static',
      source: undefined,
      box: { x1: 0, y1: 0, x2: 255, y2: 401 },
    });
    expect(layers.find((l) => l.source === 'HourTens')).toMatchObject({
      type: 'Sprite',
      frames: 3,
    });
    const arcs = layers.filter((l) => l.type === 'Arc');
    expect(arcs.map((l) => l.box && boxSize(l.box).width)).toEqual([74, 74, 74]);
  });

  test.skipIf(!stock)('names PHOSPHOR layers after its elements', async () => {
    const out = await loadProject(nodeReader(PHOSPHOR), async () => stock ?? new Uint8Array());
    const style = shownStyle(out.face, { aod: false });
    const ids = out.project.style.map((e) => e.id);
    const layers = style ? layersOf(style, render(out.face).boxes, ids) : [];
    expect(layers.map((l) => l.id)).toEqual(ids);
    expect(layers.find((l) => l.id === 'donut')).toMatchObject({ type: 'Animation', frames: 36 });
    expect(leadAnimation(style)).toMatchObject({ periodMs: 83 });
  });
});

describe('the animations', () => {
  test('play only with frames and a period, led by the longest', () => {
    expect(playingAnimations(ruleAndAnimations).map((w) => w.globalIndex)).toEqual([1, 3]);
    expect(leadAnimation(ruleAndAnimations)?.globalIndex).toBe(3);
  });

  test('a style without an Animation has no lead', () => {
    expect(leadAnimation(undefined)).toBeUndefined();
  });
});

describe('keepsSelection', () => {
  const background = { x1: 0, y1: 0, x2: 255, y2: 401 };
  const hours = { x1: 20, y1: 40, x2: 100, y2: 80 };
  const minutes = { x1: 140, y1: 40, x2: 220, y2: 80 };
  const sticker = { x1: 110, y1: 50, x2: 130, y2: 70 };
  const boxes = [background, hours, minutes, sticker];

  test('keeps the selection when pressing the background between its layers', () => {
    expect(keepsSelection(boxes, [1, 2], 0, { x: 120, y: 45 })).toBe(true);
  });

  test('drops it for a layer drawn above it or a press outside its box', () => {
    expect(keepsSelection(boxes, [1, 2], 3, { x: 120, y: 60 })).toBe(false);
    expect(keepsSelection(boxes, [1, 2], 0, { x: 120, y: 200 })).toBe(false);
  });
});
