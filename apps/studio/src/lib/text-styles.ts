/**
 * Styles of ROM text and progress lines for the date, weekday, battery, steps, calories and heart
 * rate.
 *
 * - **Text** is an appended Pair widget in one ROM font of each family, so it costs no picture
 *   memory: a size the skeleton binds (stock 69 binds MiSans 24 and 40 and Roboto Medium 16), or
 *   one the compiler binds for it, at most five bindings in all. Appended Pairs are proven in the
 *   emulator but not yet on a watch. Stock 69 already has Pairs for steps, calories and battery:
 *   restyling one of those (reusing its widget) is the edit proven on the watch, and so the safer
 *   one, but the gallery appends a new Pair so that it works the same on any face, and leaves the
 *   skeleton's Pair to be removed or kept by hand.
 * - **A progress line** is an appended Rule, proven on the watch (PHOSPHOR's battery bar).
 *
 * @module
 */

import { DataSource, fontBindings, PANEL_HEIGHT, PANEL_WIDTH, type Face } from '@fit3/format';
import {
  fontFamily,
  fontName,
  MAX_FONT_BINDINGS,
  ROM_FONTS,
  type RuleElement,
  type TextElement,
} from '@fit3/project';

import { DOT_COLOURS, WHITE, type DotColour } from './dot-digits.ts';
import type { WidgetKind, WidgetStyle } from './widget-style.ts';

/** A ROM font the face binds, as a text element names it, and its name for people. */
export interface BoundFont {
  readonly font: TextElement['font'];
  readonly label: string;
}

/**
 * The ROM fonts `face` binds, by selector and size; `binding` tells apart bindings that match, in
 * the font and in its label.
 */
export function boundFonts(face: Face): BoundFont[] {
  const bindings = [...fontBindings(face)];
  return bindings.map(([binding, { selector, pixelSize }]) => {
    const twins = bindings.filter(
      ([, other]) => other.selector === selector && other.pixelSize === pixelSize
    );
    const hasTwin = twins.length > 1;
    return {
      font: { selector, size: pixelSize, ...(hasTwin ? { binding } : {}) },
      label: `${fontName(selector, pixelSize)}${hasTwin ? ` (font_${binding})` : ''}`,
    };
  });
}

/**
 * The fonts a text on `face` can use: the ones it binds, then every ROM font it does not, which the
 * compiler binds when text asks for one (at most five bindings in all).
 */
export function textFonts(face: Face): BoundFont[] {
  const bound = boundFonts(face);
  const unbound = ROM_FONTS.filter(
    (rom) => !bound.some(({ font }) => font.selector === rom.selector && font.size === rom.size)
  );
  return [
    ...bound,
    ...unbound.map(({ selector, size }) => ({
      font: { selector, size },
      label: fontName(selector, size),
    })),
  ].toSorted((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}

const ENGLISH_TABLE = 'font_en.bin';

/** The dictionary item `face`'s weekday names start at (Monday first), if it has them. */
export function weekdayDictionary(face: Face): number | undefined {
  const tables = face.entries.flatMap((entry) => (entry.kind === 'localeTable' ? [entry] : []));
  const table = tables.find((entry) => entry.path.endsWith(ENGLISH_TABLE)) ?? tables[0];
  const monday = table?.items.findIndex((item) => /^mon/i.test(item)) ?? -1;
  return monday >= 0 ? monday : undefined;
}

interface Reading {
  readonly source: DataSource;
  readonly characters: number;
  readonly numberFormat: number;
}

const ZERO_PADDED_TWO_DIGITS = 2;

const READINGS: Readonly<Record<Exclude<WidgetKind, 'time'>, Reading>> = {
  date: { source: DataSource.Day, characters: 2, numberFormat: ZERO_PADDED_TWO_DIGITS },
  weekday: { source: DataSource.Weekday, characters: 3, numberFormat: 0 },
  battery: { source: DataSource.Battery, characters: 3, numberFormat: 0 },
  steps: { source: DataSource.Steps, characters: 5, numberFormat: 0 },
  calories: { source: DataSource.Calories, characters: 4, numberFormat: 0 },
  'heart rate': { source: DataSource.HeartRate, characters: 3, numberFormat: 0 },
};

/** The colours text and progress lines come in: the dot font's own, white first. */
export const TEXT_COLOURS: readonly DotColour[] = DOT_COLOURS;

/** The colour the gallery adds text and progress lines in until another is picked. */
export const DEFAULT_TEXT_COLOUR = WHITE.color;

/** `color` as one of `TEXT_COLOURS`, if it is one. */
export const textColourOf = (color: string) =>
  TEXT_COLOURS.find((colour) => colour.color === color.toLowerCase());

/** The font size a reading reads best in, which each family's gallery font comes nearest. */
const READING_SIZE = 30;

const distanceFromReadingSize = ({ font }: BoundFont) => Math.abs(font.size - READING_SIZE);

const byNearnessToReadingSize = (a: BoundFont, b: BoundFont) =>
  distanceFromReadingSize(a) - distanceFromReadingSize(b);

/** How many more fonts `face` may bind. */
const freeBindings = (face: Face) => MAX_FONT_BINDINGS - fontBindings(face).size;

/**
 * One font of each family text on `face` can use: the size it binds nearest a reading's, which
 * costs no binding, else the ROM size nearest it while the face may bind another.
 */
export function familyFonts(face: Face): BoundFont[] {
  const candidates = [
    ...boundFonts(face).toSorted(byNearnessToReadingSize),
    ...(freeBindings(face) > 0 ? textFonts(face).toSorted(byNearnessToReadingSize) : []),
  ];
  const byFamily = new Map<string, BoundFont>();
  for (const candidate of candidates) {
    const family = fontFamily(candidate.font.selector);
    if (!byFamily.has(family)) byFamily.set(family, candidate);
  }
  return [...byFamily.values()].toSorted((a, b) => a.label.localeCompare(b.label));
}

const CHARACTER_WIDTH_PER_PIXEL_SIZE = 0.62;
const LINE_HEIGHT_PER_PIXEL_SIZE = 1.3;
const BOX_PADDING = 4;

function textElement(
  reading: Reading,
  { font }: BoundFont,
  color: string,
  dictionary: number | undefined
): TextElement {
  const width =
    reading.characters * Math.ceil(font.size * CHARACTER_WIDTH_PER_PIXEL_SIZE) + BOX_PADDING;
  const height = Math.ceil(font.size * LINE_HEIGHT_PER_PIXEL_SIZE);
  return {
    kind: 'text',
    id: 'text',
    source: DataSource[reading.source],
    x: Math.round((PANEL_WIDTH - width) / 2),
    y: Math.round((PANEL_HEIGHT - height) / 2),
    width,
    height,
    font,
    color,
    align: 'center',
    numberFormat: reading.numberFormat,
    ...(dictionary === undefined ? {} : { dictionary }),
  };
}

/**
 * The text styles for `widget` on `face` in `color`: one font of each family, noted when it uses up
 * one of the fonts the face may still bind; none for the time.
 */
export function textStyles(
  face: Face,
  widget: WidgetKind,
  color = DEFAULT_TEXT_COLOUR
): WidgetStyle[] {
  if (widget === 'time') return [];
  const reading = READINGS[widget];
  const dictionary = widget === 'weekday' ? weekdayDictionary(face) : undefined;
  if (widget === 'weekday' && dictionary === undefined) return [];
  const bound = boundFonts(face);
  const isBound = ({ font }: BoundFont) =>
    bound.some((other) => other.font.selector === font.selector && other.font.size === font.size);
  const free = freeBindings(face);
  const bindingNote = free === 1 ? 'Uses the last free font' : `Uses 1 of ${free} free fonts`;
  return familyFonts(face).map((font) => ({
    name: font.label,
    proof: 'emulator',
    note: isBound(font) ? undefined : bindingNote,
    elements: [textElement(reading, font, color, dictionary)],
    pictures: new Map(),
  }));
}

const BAR = { length: 160, thickness: 6 } as const;

function progressLine(source: DataSource, color: string): RuleElement {
  const x = Math.round((PANEL_WIDTH - BAR.length) / 2);
  const y = Math.round(PANEL_HEIGHT / 2);
  return {
    kind: 'rule',
    id: 'bar',
    source: DataSource[source],
    x,
    y,
    x2: x + BAR.length,
    y2: y,
    thickness: BAR.thickness,
    color,
    rounded: false,
  };
}

const PROGRESS_SOURCES: Partial<Record<WidgetKind, DataSource>> = {
  battery: DataSource.Battery,
  steps: DataSource.Steps,
};

/** The progress line for `widget` in `color`: the battery, or the steps towards their goal. */
export function progressStyles(widget: WidgetKind, color = DEFAULT_TEXT_COLOUR): WidgetStyle[] {
  const source = PROGRESS_SOURCES[widget];
  if (source === undefined) return [];
  return [
    {
      name: 'Progress line',
      proof: 'watch',
      elements: [progressLine(source, color)],
      pictures: new Map(),
    },
  ];
}
