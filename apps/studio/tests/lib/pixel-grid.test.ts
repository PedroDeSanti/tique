import { describe, expect, test } from 'vitest';

import { GRID_LINE_COLOURS, GRID_SHADE_STEPS, gridShade, showsGridAt } from '@/lib/pixel-grid';

describe('the pixel grid', () => {
  test('shows only above 500%', () => {
    expect(showsGridAt(5)).toBe(false);
    expect(showsGridAt(5.01)).toBe(true);
  });

  test('lightens dark pixels and darkens light ones, fading across the mid-tones', () => {
    expect(gridShade(0, 0, 0)).toBe(0);
    expect(gridShade(255, 255, 255)).toBe(GRID_SHADE_STEPS);
    const greys = [0, 96, 128, 160, 192, 255].map((v) => gridShade(v, v, v));
    expect(greys).toEqual(greys.toSorted((a, b) => a - b));
    expect(GRID_LINE_COLOURS[0]).toBe('rgb(255 255 255 / 0.250)');
    expect(GRID_LINE_COLOURS[GRID_SHADE_STEPS]).toBe('rgb(0 0 0 / 0.160)');
  });
});
