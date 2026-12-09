import { describe, expect, test } from 'vitest';

import { animationFps, animationFrames, layersOf } from '@/lib/layers';
import { loadProject, openBin } from '@/lib/project';
import { shownStyle } from '@/lib/viewer-store';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

const stock = corpusFace(69);

describe.skipIf(!stock)('layersOf', () => {
  test('lists a stock face in draw order with types, sources and bounds', () => {
    const style = shownStyle(openBin(stock ?? new Uint8Array()).face, { aod: false });
    const layers = style ? layersOf(style) : [];
    expect(layers.map((l) => l.index)).toEqual(layers.map((_, i) => i));
    expect(layers[0]).toMatchObject({
      type: 'Static',
      source: undefined,
      bounds: { x: 0, y: 0, width: 256, height: 402 },
    });
    expect(layers.find((l) => l.source === 'HourTens')).toMatchObject({
      type: 'Sprite',
      frames: 3,
    });
    expect(layers.filter((l) => l.type === 'Arc').map((l) => l.bounds?.width)).toEqual([
      74, 74, 74,
    ]);
  });

  test('names PHOSPHOR layers after its elements and finds its 12 fps donut', async () => {
    const out = await loadProject(nodeReader(PHOSPHOR), async () => stock ?? new Uint8Array());
    const style = shownStyle(out.face, { aod: false });
    const layers = style
      ? layersOf(
          style,
          out.project.style.map((e) => e.id)
        )
      : [];
    expect(layers.map((l) => l.id)).toEqual(out.project.style.map((e) => e.id));
    const donut = layers.find((l) => l.id === 'donut');
    expect(donut).toMatchObject({ type: 'Animation', frames: 36 });
    expect(animationFps(style)).toBeCloseTo(1000 / 83, 5);
    expect(animationFrames(style)).toBe(36);
  });

  test('a face without an Animation has no fps', () => {
    const style = shownStyle(openBin(stock ?? new Uint8Array()).face, { aod: false });
    expect(animationFps(style)).toBeUndefined();
    expect(animationFrames(style)).toBe(0);
  });
});
