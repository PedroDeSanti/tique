/**
 * Time styles drawn in code: the digits 0–9 of a 5 × 7 dot font, each lit dot a square block on a
 * grid, in a few scales and colours. They become four appended digit Sprites sharing one set of
 * pictures, the kind of element proven on the watch.
 *
 * @module
 */

import type { RgbaImage } from '@fit3/format';
import {
  channelsOf,
  OPAQUE,
  picturesOf,
  type DigitElement,
  type Element,
  type Rgb,
} from '@fit3/project';

import { slugOf } from './names.ts';
import type { Size } from './viewport.ts';
import { centringOffset, isTimeDigits, TIME_DIGITS, type WidgetStyle } from './widget-style.ts';

const GLYPH_WIDTH = 5;
const DIGIT_GAP = 1;
const PAIR_GAP = 3;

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

/** A dot font look: each dot a `block`-sized square on a `cell`-sized grid, in `color`. */
export interface DotLook {
  readonly name: string;
  readonly cell: number;
  readonly block: number;
  readonly color: Rgb;
}

/** How big a dot font is drawn: `block`-sized dots on a `cell`-sized grid. */
export interface DotSize {
  readonly name: string;
  readonly cell: number;
  readonly block: number;
}

/** A colour the dot font, text and progress lines come in, as `#rrggbb`. */
export interface DotColour {
  readonly name: string;
  readonly color: string;
}

export const LARGE: DotSize = { name: 'large', cell: 10, block: 8 };
const SMALL: DotSize = { name: 'small', cell: 7, block: 6 };

export const WHITE: DotColour = { name: 'white', color: '#ffffff' };
const PHOSPHOR: DotColour = { name: 'phosphor', color: '#33ff66' };
const AMBER: DotColour = { name: 'amber', color: '#ffb000' };
const ICE: DotColour = { name: 'ice', color: '#8cc8ff' };

/** The colours a dot font comes in: the gallery's four, and a few more to recolour it with. */
export const DOT_COLOURS: readonly DotColour[] = [
  WHITE,
  PHOSPHOR,
  AMBER,
  ICE,
  { name: 'red', color: '#ff4848' },
  { name: 'magenta', color: '#ff60d0' },
];

/** The dot font in `size` and `colour`, named after both. */
export const dotLook = (size: DotSize, colour: DotColour): DotLook => ({
  name: `Dots, ${size.name}, ${colour.name}`,
  cell: size.cell,
  block: size.block,
  color: channelsOf(colour.color),
});

/** The looks the gallery offers: two scales, each in two colours. */
export const DOT_LOOKS: readonly DotLook[] = [
  dotLook(LARGE, WHITE),
  dotLook(LARGE, PHOSPHOR),
  dotLook(SMALL, AMBER),
  dotLook(SMALL, ICE),
];

/**
 * The size and colour of the dot font picture `path` was drawn in, read from its file name, which
 * {@link dotDigitStyle} makes from the look's name; `undefined` for any other picture.
 */
export function dotLookOf(path: string): { size: DotSize; colour: DotColour } | undefined {
  const looks = [LARGE, SMALL].flatMap((size) => DOT_COLOURS.map((colour) => ({ size, colour })));
  const name = path.split('/').at(-1) ?? path;
  return looks.find(({ size, colour }) =>
    name.startsWith(`${slugOf(dotLook(size, colour).name)}-`)
  );
}

/**
 * The dot font look the time `digits` are drawn in, when every one of their pictures comes from the
 * same look; `undefined` for any other digits.
 */
export function dotLookOfTime(digits: readonly Element[]): DotLook | undefined {
  if (!isTimeDigits(digits)) return undefined;
  const looks = digits.flatMap(picturesOf).map(dotLookOf);
  const [first] = looks;
  const sameLook = looks.every(
    (look) => look?.size === first?.size && look?.colour === first?.colour
  );
  return first && sameLook ? dotLook(first.size, first.colour) : undefined;
}

const BYTES_PER_PIXEL = 4;

type DotGrid = Pick<DotLook, 'cell' | 'block'>;

const gridSide = (dots: number, { cell, block }: DotGrid) => (dots - 1) * cell + block;

function glyphPicture(rows: readonly string[], look: DotLook): RgbaImage {
  const width = gridSide(GLYPH_WIDTH, look);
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

const DIGIT_STEP = GLYPH_WIDTH + DIGIT_GAP;
const PAIR_STEP = 2 * GLYPH_WIDTH + DIGIT_GAP + PAIR_GAP;
const DIGITS_PER_PAIR = 2;
const columnOf = (digit: number) =>
  Math.floor(digit / DIGITS_PER_PAIR) * PAIR_STEP + (digit % DIGITS_PER_PAIR) * DIGIT_STEP;
const TIME_COLUMNS = columnOf(TIME_DIGITS.length - 1) + GLYPH_WIDTH;
const GLYPH_HEIGHT = DIGIT_GLYPHS[0].length;

/** The dot of `look` on a grid of `cell`: as much of the cell as in `look`, with a gap left over. */
const gridOf = (look: DotLook, cell: number): DotGrid => ({
  cell,
  block: Math.max(1, Math.min(cell - 1, Math.round((cell * look.block) / look.cell))),
});

const timeFitsIn = (grid: DotGrid, { width, height }: Size) =>
  gridSide(TIME_COLUMNS, grid) <= width && gridSide(GLYPH_HEIGHT, grid) <= height;

/**
 * `look` on the widest grid whose time fits in `size`, so every dot is the same whole number of
 * pixels at any size; the finest grid, one pixel a dot, when nothing fits. A grid other than
 * `look`'s is named after its cell, which keeps the look's name in front for {@link dotLookOf}.
 */
export function fittedDotLook(look: DotLook, size: Size): DotLook {
  let cell = 1;
  while (timeFitsIn(gridOf(look, cell + 1), size)) cell++;
  if (cell === look.cell) return look;
  return { ...look, ...gridOf(look, cell), name: `${look.name}, ${cell} px` };
}

/** The time in the dot font's `look`, centred on the panel. */
export function dotDigitStyle(look: DotLook): WidgetStyle {
  const stem = slugOf(look.name);
  const glyphs = DIGIT_GLYPHS.map((rows, digit) => ({
    file: `${stem}-${digit}.png`,
    picture: glyphPicture(rows, look),
  }));
  const files = glyphs.map(({ file }) => file);
  const width = gridSide(TIME_COLUMNS, look);
  const height = gridSide(GLYPH_HEIGHT, look);
  const { dx, dy } = centringOffset({ x: 0, y: 0, width, height });
  const elements = TIME_DIGITS.map(({ source, id, frames }, i): DigitElement => ({
    kind: 'digit',
    id,
    source,
    x: dx + columnOf(i) * look.cell,
    y: dy,
    images: files.slice(0, frames),
    format: 'rgb565a',
  }));
  const pictures = new Map(glyphs.map(({ file, picture }) => [file, picture]));
  return { name: look.name, proof: 'watch', elements, pictures };
}
