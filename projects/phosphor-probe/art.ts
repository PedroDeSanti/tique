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
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '\\': ['10000', '01000', '01000', '00100', '00010', '00010', '00001'],
  '#': ['11111', '11111', '11111', '11111', '11111', '11111', '11111'],
};

const HEART = ['01101100', '11111110', '11111110', '11111110', '01111100', '00111000', '00010000'];

const WEEKDAYS_FROM_MONDAY = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];
const SPINNER = ['|', '/', '-', '\\'];
const ANIMATION_FRAMES = 8;

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const PHOSPHOR: Rgb = [70, 255, 122];
const PHOSPHOR_SCAN: Rgb = [40, 190, 88];
const DIM: Rgb = [28, 122, 58];
const FAINT: Rgb = [14, 60, 30];
const AOD_GREEN: Rgb = [30, 140, 66];
const CRT_SHADES: readonly Rgb[] = [
  [0, 4, 2],
  [2, 10, 5],
  [4, 18, 9],
  [6, 26, 13],
];

const OPAQUE = 255;
const HALO_ALPHA = 90;
/** Squares at falling coverage beside the weekday: on the band they must fade, not look alike. */
const SWATCH_ALPHAS = [255, 170, 85, 35];
const SWATCH = { size: 16, gap: 6, margin: 12 };

/** Each lit glyph dot becomes a `block`-sized square placed on a `cell`-sized grid. */
type DotGrid = { cell: number; block: number };

const DIGIT: DotGrid = { cell: 16, block: 14 };
const LABEL: DotGrid = { cell: 2, block: 2 };
const WEEKDAY: DotGrid = { cell: 4, block: 3 };
const PROMPT: DotGrid = { cell: 2, block: 2 };
const HEART_GRID: DotGrid = { cell: 3, block: 3 };

const LABELS_Y = 344;
/** See-through margin around the heart, so the squeeze trims it and moves the sprite. */
const HEART_PADDING = 3;

function blank(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function paint(image: RgbaImage, x: number, y: number, [r, g, b]: Rgb, alpha = OPAQUE) {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  image.data.set([r, g, b, alpha], (y * image.width + x) * 4);
}

const isPainted = (image: RgbaImage, x: number, y: number) =>
  x >= 0 &&
  y >= 0 &&
  x < image.width &&
  y < image.height &&
  image.data[(y * image.width + x) * 4 + 3] === OPAQUE;

function textSize(text: string, grid: DotGrid) {
  const columns = text.length * GLYPH_WIDTH + (text.length - 1);
  return {
    width: columns * grid.cell - (grid.cell - grid.block),
    height: GLYPH_HEIGHT * grid.cell - (grid.cell - grid.block),
  };
}

/** Draws `rows` of 0/1 dots at (left, top) on `image`, each lit dot a `grid.block` square. */
function drawDots(
  image: RgbaImage,
  rows: readonly string[],
  left: number,
  top: number,
  grid: DotGrid,
  colorAt: (y: number) => Rgb
) {
  rows.forEach((row, dotY) =>
    row.split('').forEach((dot, dotX) => {
      if (dot !== '1') return;
      const x0 = left + dotX * grid.cell;
      const y0 = top + dotY * grid.cell;
      for (let y = y0; y < y0 + grid.block; y++)
        for (let x = x0; x < x0 + grid.block; x++) paint(image, x, y, colorAt(y - y0));
    })
  );
}

function drawText(
  image: RgbaImage,
  text: string,
  left: number,
  top: number,
  grid: DotGrid,
  colorAt: (y: number) => Rgb
) {
  text.split('').forEach((character, index) => {
    const rows = GLYPHS[character];
    if (!rows) throw new Error(`no glyph for ${character}`);
    drawDots(image, rows, left + index * (GLYPH_WIDTH + 1) * grid.cell, top, grid, colorAt);
  });
}

const solid = (color: Rgb) => () => color;

/** CRT scanlines through a dot: every third row of it a shade darker. */
const scanned = (y: number) => (y % 3 === 2 ? PHOSPHOR_SCAN : PHOSPHOR);

function bitmapText(text: string, grid: DotGrid, colorAt: (y: number) => Rgb) {
  const { width, height } = textSize(text, grid);
  const image = blank(width, height);
  drawText(image, text, 0, 0, grid, colorAt);
  return image;
}

/**
 * `text` with a one-pixel see-through halo around every dot, then the coverage swatches: the
 * partial-alpha palette probe.
 */
function haloText(text: string, grid: DotGrid) {
  const { width, height } = textSize(text, grid);
  const swatchesLeft = width + 2 + SWATCH.margin;
  const image = blank(
    swatchesLeft + SWATCH_ALPHAS.length * (SWATCH.size + SWATCH.gap) - SWATCH.gap,
    height + 2
  );
  drawText(image, text, 1, 1, grid, solid(PHOSPHOR));
  SWATCH_ALPHAS.forEach((alpha, k) => {
    const left = swatchesLeft + k * (SWATCH.size + SWATCH.gap);
    const top = Math.floor((image.height - SWATCH.size) / 2);
    for (let y = top; y < top + SWATCH.size; y++)
      for (let x = left; x < left + SWATCH.size; x++) paint(image, x, y, PHOSPHOR, alpha);
  });
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      if (isPainted(image, x, y)) continue;
      const nearDot = [-1, 0, 1].some((dy) =>
        [-1, 0, 1].some((dx) => isPainted(image, x + dx, y + dy))
      );
      if (nearDot) paint(image, x, y, PHOSPHOR, HALO_ALPHA);
    }
  return image;
}

/** The ordered-dither threshold in 0–1 for a cell of the 4×4 Bayer matrix. */
const bayerThreshold = (x: number, y: number) =>
  ((BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16;

/** A dark CRT tube: a dithered glow brighter at the centre, dimmed on every other row. */
function background() {
  const image = blank(PANEL_WIDTH, PANEL_HEIGHT);
  const levels = CRT_SHADES.length - 1;
  for (let y = 0; y < PANEL_HEIGHT; y++)
    for (let x = 0; x < PANEL_WIDTH; x++) {
      const dx = (x - PANEL_WIDTH / 2) / (PANEL_WIDTH / 2);
      const dy = (y - PANEL_HEIGHT / 2) / (PANEL_HEIGHT / 2);
      const glow = Math.max(0, 1 - (dx * dx + dy * dy) * 0.8) * (y % 2 === 0 ? 1 : 0.55);
      const shade = glow * levels;
      const level = Math.min(
        levels,
        Math.floor(shade) + (shade % 1 > bayerThreshold(x, y) ? 1 : 0)
      );
      paint(image, x, y, CRT_SHADES[level]!);
    }
  drawText(image, 'FIT3 PROBE', 22, 14, LABEL, solid(DIM));
  drawText(image, '231', 210, 14, LABEL, solid(FAINT));
  const labels = [
    { text: 'STP', x: 22 },
    { text: 'BPM', x: 108 },
    { text: 'BAT', x: 192 },
  ];
  for (const { text, x } of labels) drawText(image, text, x, LABELS_Y, LABEL, solid(DIM));
  for (let x = 22; x < 234; x += 4) paint(image, x, 284, FAINT);
  return image;
}

/** A shell prompt whose cursor blinks and spinner turns: the cropped Indexed8 animation probe. */
function promptFrame(frame: number) {
  const image = blank(PANEL_WIDTH, 20);
  drawText(image, '> WATCH -N1 HR', 22, 4, PROMPT, solid(DIM));
  drawText(image, SPINNER[frame % SPINNER.length]!, 194, 4, PROMPT, solid(PHOSPHOR));
  if (frame < ANIMATION_FRAMES / 2) drawText(image, '#', 214, 4, PROMPT, solid(PHOSPHOR));
  return image;
}

/** Frame 0 is a hollow heart (no reading yet); every other frame is a lit heart. */
function heart(lit: boolean) {
  const image = blank(
    HEART[0]!.length * HEART_GRID.cell + 2 * HEART_PADDING,
    HEART.length * HEART_GRID.cell + 2 * HEART_PADDING
  );
  drawDots(image, HEART, HEART_PADDING, HEART_PADDING, HEART_GRID, solid(lit ? PHOSPHOR : DIM));
  if (lit) return image;
  const hollow = blank(image.width, image.height);
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      if (!isPainted(image, x, y)) continue;
      const inside = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].every(([dx, dy]) => isPainted(image, x + dx!, y + dy!));
      if (!inside) paint(hollow, x, y, DIM);
    }
  return hollow;
}

function save(path: string, image: RgbaImage) {
  const file = join(ASSETS, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, encodePng(image));
}

if (import.meta.main) {
  save('bg.png', background());
  save('time/blank.png', blank(1, 1));
  for (let digit = 0; digit <= 9; digit++) {
    save(`time/${digit}.png`, bitmapText(String(digit), DIGIT, scanned));
    save(`aod/${digit}.png`, bitmapText(String(digit), DIGIT, solid(AOD_GREEN)));
  }
  WEEKDAYS_FROM_MONDAY.forEach((label, index) =>
    save(`weekday/${index}.png`, haloText(label, WEEKDAY))
  );
  for (let frame = 0; frame < ANIMATION_FRAMES; frame++)
    save(`prompt/${frame}.png`, promptFrame(frame));
  save('heart/0.png', heart(false));
  save('heart/1.png', heart(true));
}
