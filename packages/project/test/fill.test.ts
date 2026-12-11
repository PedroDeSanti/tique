import { describe, expect, test } from 'vitest';
import { PANEL_HEIGHT, PANEL_WIDTH } from '../../format/src/index.ts';
import { filledPanel } from '../src/index.ts';

const pixelAt = (data: Uint8ClampedArray, x: number, y: number) => {
  const at = (y * PANEL_WIDTH + x) * 4;
  return [...data.subarray(at, at + 4)];
};

describe('filledPanel', () => {
  test('fills the whole panel with one opaque colour', () => {
    const { width, height, data } = filledPanel('#1e90ff');
    expect([width, height]).toEqual([PANEL_WIDTH, PANEL_HEIGHT]);
    expect(pixelAt(data, 0, 0)).toEqual([0x1e, 0x90, 0xff, 255]);
    expect(pixelAt(data, PANEL_WIDTH - 1, PANEL_HEIGHT - 1)).toEqual([0x1e, 0x90, 0xff, 255]);
  });

  test('blends from the top colour on the first row to the bottom one on the last', () => {
    const { data } = filledPanel('#000000', '#ff0000');
    expect(pixelAt(data, 10, 0)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(data, 10, 200)).toEqual([127, 0, 0, 255]);
    expect(pixelAt(data, 10, PANEL_HEIGHT - 1)).toEqual([255, 0, 0, 255]);
  });

  test('refuses what is not a #rrggbb colour', () => {
    expect(() => filledPanel('red')).toThrow('#rrggbb');
  });
});
