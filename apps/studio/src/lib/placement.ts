/**
 * Where a widget added from the gallery lands: each kind has a slot on the panel, the time in the
 * top third, the date and the weekday under it, the readings stacked in the lower third. When
 * something already sits there, it moves down to the first free spot that still fits on the panel.
 * A picture covering the whole panel is a background and takes no spot.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';

import type { Offset } from './edit.ts';
import type { WidgetKind } from './widget-style.ts';

const SLOT_TOPS: Readonly<Record<WidgetKind, number>> = {
  time: 60,
  date: 145,
  weekday: 185,
  battery: 270,
  steps: 302,
  calories: 334,
  'heart rate': 366,
};

const coversPanel = (box: Area) =>
  box.x1 <= 0 && box.y1 <= 0 && box.x2 >= PANEL_WIDTH - 1 && box.y2 >= PANEL_HEIGHT - 1;

const overlaps = (a: Area, b: Area) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;

/**
 * How far to move a new `widget` drawn in `drawn` so that it sits centred across the panel in its
 * slot, or lower down where it overlaps none of `taken`; in its slot when nowhere below is free.
 */
export function placementOffset(widget: WidgetKind, drawn: Area, taken: readonly Area[]): Offset {
  const width = drawn.x2 - drawn.x1 + 1;
  const height = drawn.y2 - drawn.y1 + 1;
  const left = Math.round((PANEL_WIDTH - width) / 2);
  const at = (top: number): Area => ({
    x1: left,
    y1: top,
    x2: left + width - 1,
    y2: top + height - 1,
  });
  const occupied = taken.filter((box) => !coversPanel(box));
  const slot = Math.max(0, Math.min(SLOT_TOPS[widget], PANEL_HEIGHT - height));
  let top = slot;
  while (top + height <= PANEL_HEIGHT) {
    const blocking = occupied.filter((box) => overlaps(box, at(top)));
    if (blocking.length === 0) return { dx: left - drawn.x1, dy: top - drawn.y1 };
    top = Math.max(...blocking.map((box) => box.y2)) + 1;
  }
  return { dx: left - drawn.x1, dy: slot - drawn.y1 };
}
