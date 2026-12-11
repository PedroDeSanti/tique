/**
 * Time styles taken from Samsung's stock faces: the four digit sprites of a stock face's time (hour
 * tens and units, minute tens and units), with their pictures and their places relative to each
 * other. The `.bin` is fetched from the archive mirror at run time and decompiled in the browser,
 * so no Samsung picture is part of this app. Appended digit Sprites are proven on the watch.
 *
 * @module
 */

import { PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '@fit3/format';
import { decompile, sourceId, type DigitElement, type Element } from '@fit3/project';

import { slugOf } from './names.ts';
import { centringOffset, TIME_DIGITS, type Bounds, type WidgetStyle } from './widget-style.ts';

/**
 * Stock faces whose time is exactly four digit sprites, picked from a scan of the whole catalogue
 * for varied looks with transparent digits (`rgb565a`) small enough to share the 800 KiB picture
 * memory with a background. Only their ids live here, with names that describe their digits.
 */
export const STOCK_DIGIT_FACES = [
  { id: 120, name: 'Segment display' },
  { id: 13, name: 'Heavy rounded, blue' },
  { id: 39, name: 'Heavy stacked, red edge' },
  { id: 43, name: 'Thin stacked, green' },
  { id: 47, name: 'Rounded, pink' },
  { id: 66, name: 'Italic heavy, stacked' },
  { id: 105, name: 'Diagonal, lime' },
  { id: 111, name: 'Italic outline' },
  { id: 114, name: 'Condensed bold' },
] as const;

const isDigitOf = (source: number) => (element: Element) =>
  element.kind === 'digit' && sourceId(element.source) === source;

function soleDigit(elements: readonly Element[], source: number): DigitElement | undefined {
  const [digit, ...others] = elements.filter(isDigitOf(source));
  return digit?.kind === 'digit' && others.length === 0 ? digit : undefined;
}

function renamedPictures(digits: readonly DigitElement[], name: string) {
  const stem = slugOf(name);
  const paths = new Set(digits.flatMap((digit) => digit.images));
  return [...paths].map((path, i) => ({ path, file: `${stem}-${i}.png` }));
}

function boundsOf(digits: readonly DigitElement[], pictures: ReadonlyMap<string, RgbaImage>) {
  const boxes = digits.flatMap((digit) =>
    digit.images.flatMap((path) => {
      const picture = pictures.get(path);
      return picture
        ? [{ x: digit.x, y: digit.y, width: picture.width, height: picture.height }]
        : [];
    })
  );
  const left = Math.min(PANEL_WIDTH, ...boxes.map((box) => box.x));
  const top = Math.min(PANEL_HEIGHT, ...boxes.map((box) => box.y));
  const right = Math.max(0, ...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(0, ...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top } satisfies Bounds;
}

function movedDigit(
  { source, x, y, images, format }: DigitElement,
  id: string,
  { dx, dy }: { readonly dx: number; readonly dy: number },
  nameOf: (path: string) => string
): DigitElement {
  return {
    kind: 'digit',
    id,
    source,
    x: x + dx,
    y: y + dy,
    images: images.map(nameOf),
    ...(format ? { format } : {}),
  };
}

/**
 * The time digits of stock face `bytes` as a style named `name`, centred on the panel. Throws when
 * its time is not exactly one digit sprite for each of the four time digits.
 */
export function stockDigitStyle(bytes: Uint8Array, name: string): WidgetStyle {
  const { project, assets } = decompile(bytes, { skeleton: 0 });
  const found = TIME_DIGITS.flatMap(({ source, id }) => {
    const digit = soleDigit(project.style, source);
    return digit ? [{ digit, id }] : [];
  });
  if (found.length !== TIME_DIGITS.length)
    throw new Error(`${name} has no four time digits to take`);
  const digits = found.map(({ digit }) => digit);
  const offset = centringOffset(boundsOf(digits, assets));
  const renamed = renamedPictures(digits, name);
  const names = new Map(renamed.map(({ path, file }) => [path, file]));
  const nameOf = (path: string) => names.get(path) ?? path;
  const elements = found.map(({ digit, id }) => movedDigit(digit, id, offset, nameOf));
  const pictures = new Map(
    renamed.flatMap(({ path, file }): [string, RgbaImage][] => {
      const picture = assets.get(path);
      return picture ? [[file, picture]] : [];
    })
  );
  return { name, proof: 'watch', elements, pictures };
}
