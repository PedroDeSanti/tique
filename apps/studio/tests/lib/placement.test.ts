import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import { describe, expect, test } from 'vitest';

import { placementOffset } from '@/lib/placement';

const drawnAt = (x1: number, y1: number, width: number, height: number): Area => ({
  x1,
  y1,
  x2: x1 + width - 1,
  y2: y1 + height - 1,
});

const placedTop = (offset: { dy: number }, drawn: Area) => drawn.y1 + offset.dy;

const BACKGROUND = drawnAt(0, 0, PANEL_WIDTH, PANEL_HEIGHT);

describe('placementOffset', () => {
  test('centres a widget across the panel in its slot, a background notwithstanding', () => {
    const drawn = drawnAt(10, 300, 100, 40);
    const offset = placementOffset('time', drawn, [BACKGROUND]);
    expect(drawn.x1 + offset.dx).toBe((PANEL_WIDTH - 100) / 2);
    expect(placedTop(offset, drawn)).toBe(60);
  });

  test('puts the time above the date and weekday, and the readings in the lower third', () => {
    const drawn = drawnAt(0, 0, 40, 20);
    const top = (widget: Parameters<typeof placementOffset>[0]) =>
      placedTop(placementOffset(widget, drawn, []), drawn);
    expect(top('time')).toBeLessThan(top('date'));
    expect(top('date')).toBeLessThan(top('weekday'));
    for (const reading of ['battery', 'steps', 'calories', 'heart rate'] as const)
      expect(top(reading)).toBeGreaterThanOrEqual(PANEL_HEIGHT * (2 / 3));
  });

  test('moves down below what already sits in the slot', () => {
    const drawn = drawnAt(0, 0, 60, 30);
    const time = drawnAt(50, 50, 150, 70);
    const offset = placementOffset('date', drawn, [time, drawnAt(0, 140, 256, 20)]);
    expect(placedTop(offset, drawn)).toBe(160);
  });

  test('keeps the slot when nothing below it is free', () => {
    const drawn = drawnAt(0, 0, 60, 30);
    const lowerHalf = drawnAt(0, 200, PANEL_WIDTH, PANEL_HEIGHT - 200);
    const offset = placementOffset('battery', drawn, [lowerHalf, drawnAt(0, 0, 10, 10)]);
    expect(placedTop(offset, drawn)).toBe(270);
  });

  test('keeps a slot near the bottom on the panel', () => {
    const drawn = drawnAt(0, 0, 60, 52);
    expect(placedTop(placementOffset('heart rate', drawn, []), drawn)).toBe(PANEL_HEIGHT - 52);
  });
});
