/**
 * Time styles taken from Samsung's stock faces: the four digit sprites of a stock face's time (hour
 * tens and units, minute tens and units), with their pictures and their places relative to each
 * other. The `.bin` is fetched from the archive mirror at run time and decompiled in the browser,
 * so no Samsung picture is part of this app. Appended digit Sprites are proven on the watch.
 *
 * @module
 */

import { DataSource, PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '@fit3/format';
import { decompile, sourceId, type DigitElement, type Element } from '@fit3/project';

import { centringOffset, type Bounds, type WidgetStyle } from './widget-style.ts';

/**
 * Stock faces whose time is exactly four digit sprites, picked from a scan of the whole catalogue
 * for varied looks with transparent digits (`rgb565a`) small enough to share the 800 KiB picture
 * memory with a background. Only their ids and names live here.
 */
export const STOCK_DIGIT_FACES = [
  { id: 120, name: 'Classic digital' },
  { id: 13, name: 'Wish' },
  { id: 39, name: 'Sand dune' },
  { id: 43, name: 'Activity arc' },
  { id: 47, name: 'Mirrored curves' },
  { id: 66, name: 'Angled info' },
  { id: 105, name: 'Fitness pro 2' },
  { id: 111, name: 'Multiplex digital' },
  { id: 114, name: 'Hanging ribbons' },
] as const;

const TIME_DIGITS = [
  { source: DataSource.HourTens, id: 'hour tens' },
  { source: DataSource.HourUnits, id: 'hour units' },
  { source: DataSource.MinuteTens, id: 'minute tens' },
  { source: DataSource.MinuteUnits, id: 'minute units' },
] as const;

const isDigitOf = (source: number) => (element: Element) =>
  element.kind === 'digit' && sourceId(element.source) === source;

/** The one digit element of `elements` drawing `source`, if there is exactly one. */
function soleDigit(elements: readonly Element[], source: number): DigitElement | undefined {
  const [digit, ...others] = elements.filter(isDigitOf(source));
  return digit?.kind === 'digit' && others.length === 0 ? digit : undefined;
}

/** File names for the pictures of `digits`, after the style's name and in order of first use. */
function pictureNames(digits: readonly DigitElement[], name: string): Map<string, string> {
  const paths = new Set(digits.flatMap((digit) => digit.images));
  const stem = name.toLowerCase().replaceAll(' ', '-');
  return new Map([...paths].map((path, i) => [path, `${stem}-${i}.png`]));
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

/** A stock digit as a new element: named `id`, moved by `dx`/`dy`, its pictures renamed. */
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
 * The time digits of stock face `bytes` as a style named `name`, centred on the panel; `undefined`
 * when its time is not exactly one digit sprite for each of the four time digits.
 */
export function stockDigitStyle(bytes: Uint8Array, name: string): WidgetStyle | undefined {
  const { project, assets } = decompile(bytes, { skeleton: 0 });
  const found = TIME_DIGITS.flatMap(({ source }) => soleDigit(project.style, source) ?? []);
  if (found.length !== TIME_DIGITS.length) return undefined;
  const offset = centringOffset(boundsOf(found, assets));
  const names = pictureNames(found, name);
  const nameOf = (path: string) => names.get(path) ?? path;
  const elements = found.map((digit, i) =>
    movedDigit(digit, TIME_DIGITS[i]?.id ?? digit.id, offset, nameOf)
  );
  const pictures = new Map(
    [...names].flatMap(([path, file]): [string, RgbaImage][] => {
      const picture = assets.get(path);
      return picture ? [[file, picture]] : [];
    })
  );
  return { name, proof: 'watch', elements, pictures };
}
