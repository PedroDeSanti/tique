import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '../../packages/format/src/index.ts';
import { encodePng } from '../../packages/project/node/index.ts';

const ASSETS = join(import.meta.dirname, 'assets');
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;

type Rgb = readonly [number, number, number];

const GLYPHS: Record<string, readonly string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
};

const WEEKDAYS_FROM_MONDAY = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const NEAR_BLACK: Rgb = [6, 4, 10];
const BACKGROUND_SHADES: readonly Rgb[] = [
  NEAR_BLACK,
  [14, 8, 24],
  [24, 12, 40],
  [34, 16, 56],
  [46, 22, 74],
];

const DIGIT: DotGrid = { cell: 18, block: 16 };
const WEEKDAY: DotGrid = { cell: 5, block: 4 };
const BATTERY_TRACK = { x: 40, x2: 215, y: 368, thickness: 4 };

const WHITE: Rgb = [255, 255, 255];
const LAVENDER: Rgb = [200, 180, 255];
const AOD_GREY: Rgb = [170, 160, 190];
const TRACK: Rgb = [70, 48, 100];

function blank(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function paint(image: RgbaImage, x: number, y: number, [r, g, b]: Rgb) {
  const offset = (y * image.width + x) * 4;
  image.data.set([r, g, b, 255], offset);
}

/** Each lit glyph dot becomes a `block`-sized square placed on a `cell`-sized grid. */
type DotGrid = { cell: number; block: number };

function bitmapText(
  text: string,
  grid: DotGrid,
  color: Rgb,
  isLit = (_x: number, _y: number) => true
) {
  const glyphGap = 1;
  const columns = text.length * GLYPH_WIDTH + (text.length - 1) * glyphGap;
  const image = blank(
    columns * grid.cell - (grid.cell - grid.block),
    GLYPH_HEIGHT * grid.cell - (grid.cell - grid.block)
  );
  text.split('').forEach((character, index) => {
    const rows = GLYPHS[character];
    if (!rows) throw new Error(`no glyph for ${character}`);
    const glyphLeft = index * (GLYPH_WIDTH + glyphGap);
    rows.forEach((row, dotY) =>
      row.split('').forEach((dot, dotX) => {
        if (dot !== '1') return;
        const left = (glyphLeft + dotX) * grid.cell;
        const top = dotY * grid.cell;
        for (let y = top; y < top + grid.block; y++)
          for (let x = left; x < left + grid.block; x++) if (isLit(x, y)) paint(image, x, y, color);
      })
    );
  });
  return image;
}

/** The ordered-dither threshold in 0–1 for a cell of the 4×4 Bayer matrix. */
const bayerThreshold = (x: number, y: number) =>
  ((BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16;

function background() {
  const image = blank(PANEL_WIDTH, PANEL_HEIGHT);
  const levels = BACKGROUND_SHADES.length - 1;
  for (let y = 0; y < PANEL_HEIGHT; y++)
    for (let x = 0; x < PANEL_WIDTH; x++) {
      const towardsBottom = (y / (PANEL_HEIGHT - 1)) ** 1.4;
      const towardsRight = x / (PANEL_WIDTH - 1);
      const shade = (towardsBottom * 0.85 + towardsRight * 0.15) * levels;
      const threshold = bayerThreshold(x >> 1, y >> 1);
      const level = Math.min(levels, Math.floor(shade) + (shade % 1 > threshold ? 1 : 0));
      paint(image, x, y, BACKGROUND_SHADES[level] ?? NEAR_BLACK);
    }
  const { x, x2, y, thickness } = BATTERY_TRACK;
  for (let row = y; row < y + thickness; row++)
    for (let column = x; column <= x2; column++)
      if ((column + row) % 2 === 0) paint(image, column, row, TRACK);
  return image;
}

function save(path: string, image: RgbaImage) {
  const file = join(ASSETS, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, encodePng(image));
}

if (import.meta.main) {
  save('bg.png', background());
  for (let digit = 0; digit <= 9; digit++) {
    save(`time/${digit}.png`, bitmapText(String(digit), DIGIT, WHITE));
    save(
      `aod/time/${digit}.png`,
      bitmapText(String(digit), DIGIT, AOD_GREY, (x, y) => (x + y) % 2 === 0)
    );
  }
  WEEKDAYS_FROM_MONDAY.forEach((label, index) =>
    save(`weekday/${index}.png`, bitmapText(label, WEEKDAY, LAVENDER))
  );
}
