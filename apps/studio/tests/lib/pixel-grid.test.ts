import { describe, expect, test } from 'vitest';

import { GRID_MIN_SCALE, gridOpacity } from '@/lib/pixel-grid';

describe('the pixel grid', () => {
  test('stays out below 600%', () => {
    expect(GRID_MIN_SCALE).toBe(6);
    expect(gridOpacity(3)).toBe(0);
    expect(gridOpacity(5.99)).toBe(0);
  });

  test('fades in from 600% to full strength at 1200%, and stays faint', () => {
    const opacities = [6, 8, 10, 12, 16].map(gridOpacity);
    expect(opacities[0]).toBeGreaterThan(0);
    expect(opacities).toEqual(opacities.toSorted((a, b) => a - b));
    expect(gridOpacity(12)).toBe(gridOpacity(16));
    expect(gridOpacity(16)).toBeLessThanOrEqual(0.2);
  });
});
