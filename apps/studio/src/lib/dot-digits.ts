/**
 * Time styles drawn in code: the digits 0–9 of a 5 × 7 dot font, each lit dot a square block on a
 * grid, in a few scales and colours. They become four appended digit Sprites sharing one set of
 * pictures, the kind of element proven on the watch.
 *
 * @module
 */

import { DataSource, type RgbaImage } from '@fit3/format';
import type { DigitElement } from '@fit3/project';

import { centringOffset, type WidgetStyle } from './widget-style.ts';

const GLYPH_COLUMNS = 5;

/** The digits 0–9 of the dot font, a row of dots per string, top first. */
const DIGIT_GLYPHS = [
  ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
] as const;

type Rgb = readonly [number, number, number];

/** A dot font look: each dot a `block`-sized square on a `cell`-sized grid, in `color`. */
export interface DotLook {
  readonly name: string;
  readonly cell: number;
  readonly block: number;
  readonly color: Rgb;
}

/** The looks the gallery offers: two scales, each in two colours. */
export const DOT_LOOKS: readonly DotLook[] = [
  { name: 'Dots, large, white', cell: 10, block: 8, color: [255, 255, 255] },
  { name: 'Dots, large, phosphor', cell: 10, block: 8, color: [51, 255, 102] },
  { name: 'Dots, small, amber', cell: 7, block: 6, color: [255, 176, 0] },
  { name: 'Dots, small, ice', cell: 7, block: 6, color: [140, 200, 255] },
];

const OPAQUE = 255;
const BYTES_PER_PIXEL = 4;

/** A dot grid's side for `dots` dots: the last dot needs only its block, not a whole cell. */
const gridSide = (dots: number, { cell, block }: DotLook) => (dots - 1) * cell + block;

function glyphPicture(rows: readonly string[], look: DotLook): RgbaImage {
  const width = gridSide(GLYPH_COLUMNS, look);
  const height = gridSide(rows.length, look);
  const data = new Uint8ClampedArray(width * height * BYTES_PER_PIXEL);
  const lit = [...look.color, OPAQUE];
  rows.forEach((row, dotY) =>
    row.split('').forEach((dot, dotX) => {
      if (dot !== '1') return;
      for (let y = dotY * look.cell; y < dotY * look.cell + look.block; y++)
        for (let x = dotX * look.cell; x < dotX * look.cell + look.block; x++)
          data.set(lit, (y * width + x) * BYTES_PER_PIXEL);
    })
  );
  return { width, height, data };
}

/** Where each of the four time digits starts, in cells: a dot apart, and two between the pairs. */
const DIGIT_COLUMNS = [
  { source: DataSource.HourTens, id: 'hour tens', column: 0, frames: 3 },
  { source: DataSource.HourUnits, id: 'hour units', column: 6, frames: 10 },
  { source: DataSource.MinuteTens, id: 'minute tens', column: 14, frames: 6 },
  { source: DataSource.MinuteUnits, id: 'minute units', column: 20, frames: 10 },
] as const;

const TIME_COLUMNS = 25;

/** The time in the dot font's `look`, centred on the panel. */
export function dotDigitStyle(look: DotLook): WidgetStyle {
  const stem = look.name.toLowerCase().replaceAll(', ', '-');
  const fileOf = (digit: number) => `${stem}-${digit}.png`;
  const files = DIGIT_GLYPHS.map((_, digit) => fileOf(digit));
  const pictures = new Map(
    DIGIT_GLYPHS.map((rows, digit) => [fileOf(digit), glyphPicture(rows, look)])
  );
  const width = gridSide(TIME_COLUMNS, look);
  const height = gridSide(DIGIT_GLYPHS[0].length, look);
  const { dx, dy } = centringOffset({ x: 0, y: 0, width, height });
  const elements = DIGIT_COLUMNS.map(({ source, id, column, frames }): DigitElement => ({
    kind: 'digit',
    id,
    source,
    x: dx + column * look.cell,
    y: dy,
    images: files.slice(0, frames),
    format: 'rgb565a',
  }));
  return { name: look.name, proof: 'watch', elements, pictures };
}
