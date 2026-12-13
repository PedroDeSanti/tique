/**
 * A widget style of the gallery, and the group it becomes when it is added to a face: its elements
 * named so they clash with nothing in the list, in one layer group named after the widget, and
 * pointing at the picture files the folder gave them.
 *
 * @module
 */

import {
  DataSource,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  TIME_DIGIT_SOURCES,
  type RgbaImage,
} from '@fit3/format';
import { picturesOf, sourceId, withPicturesOf, type Element } from '@fit3/project';

import { hasSource, movedElement, type Offset, type Revision } from './edit.ts';
import { claimName } from './names.ts';

/** What the gallery can add to a face. */
export const WIDGETS = [
  'time',
  'date',
  'weekday',
  'battery',
  'steps',
  'calories',
  'heart rate',
] as const;

export type WidgetKind = (typeof WIDGETS)[number];

/** How far a style's kind of element is proven: drawn by the band itself, or by the emulator only. */
export type Proof = 'watch' | 'emulator';

/**
 * A style the gallery offers: elements placed on the panel, and the pictures they name by file
 * name; `note` says what adding it costs the face, when it costs more than it shows.
 */
export interface WidgetStyle {
  readonly name: string;
  readonly proof: Proof;
  readonly note?: string;
  readonly elements: readonly Element[];
  readonly pictures: ReadonlyMap<string, RgbaImage>;
}

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const centringOffset = ({ x, y, width, height }: Bounds) => ({
  dx: Math.round((PANEL_WIDTH - width) / 2) - x,
  dy: Math.round((PANEL_HEIGHT - height) / 2) - y,
});

type TimeDigitSource = (typeof TIME_DIGIT_SOURCES)[number];

const TIME_DIGIT_OF: Readonly<Record<TimeDigitSource, { id: string; frames: number }>> = {
  [DataSource.HourTens]: { id: 'hour tens', frames: 3 },
  [DataSource.HourUnits]: { id: 'hour units', frames: 10 },
  [DataSource.MinuteTens]: { id: 'minute tens', frames: 6 },
  [DataSource.MinuteUnits]: { id: 'minute units', frames: 10 },
};

/** The four digits of the time, each with as many pictures as it has values: 0–2, 0–9, 0–5, 0–9. */
export const TIME_DIGITS = TIME_DIGIT_SOURCES.map((source) => {
  const { id, frames } = TIME_DIGIT_OF[source];
  return { source, id, frames };
});

const isStillPicture = (element: Element) =>
  element.kind === 'image' && element.source === undefined;

/**
 * Whether `elements` are the four digits of the time, as the gallery's time styles draw it, with
 * any still pictures beside them, like a stock time's colon.
 */
export function isTimeDigits(elements: readonly Element[]) {
  const digits = elements.filter((element) => !isStillPicture(element));
  return (
    digits.length === TIME_DIGITS.length &&
    TIME_DIGITS.every(({ source }) =>
      digits.some((element) => hasSource(element) && sourceId(element.source) === source)
    )
  );
}

/** `style` with every element moved by `offset`. */
export const movedStyle = (style: WidgetStyle, offset: Offset): WidgetStyle => ({
  ...style,
  elements: style.elements.map((element) => movedElement(element, offset)),
});

/** `widget`, or `widget 2`, `widget 3`… whichever no element of `elements` has as its group. */
export function freeGroupName(elements: readonly Element[], widget: WidgetKind): string {
  const taken = new Set(elements.map((element) => element.group));
  let name: string = widget;
  for (let n = 2; taken.has(name); n++) name = `${widget} ${n}`;
  return name;
}

/**
 * The elements of `style` as one new group of `elements`' list: in group `group`, with ids no
 * element there has, and their pictures under the names `rename` gives them in the folder.
 */
export function styleAsGroup(
  style: WidgetStyle,
  elements: readonly Element[],
  group: string,
  rename: (path: string) => string
): Element[] {
  const ids = new Set(elements.map((element) => element.id.toLowerCase()));
  return style.elements.map((element) => ({
    ...withPicturesOf(element, picturesOf(element).map(rename)),
    id: claimName(ids, `${group} ${element.id}`),
    group,
  }));
}

/** `revision` with `added` drawn on top of the style and `face` as the face they compile to. */
export const withAdded = (
  revision: Revision,
  added: readonly Element[],
  face: Revision['face']
): Revision => ({
  project: { ...revision.project, style: [...revision.project.style, ...added] },
  face,
});
