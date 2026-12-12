/**
 * Time styles taken from Samsung's stock faces: the four digit sprites of a stock face's time (hour
 * tens and units, minute tens and units) and the still picture between hour and minutes (its colon),
 * with their pictures and their places relative to each other. The `.bin` is fetched from the archive mirror at run time and decompiled in the browser,
 * so no Samsung picture is part of this app. Appended digit Sprites are proven on the watch.
 *
 * @module
 */

import {
  DataSource,
  isTimeSeparator,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type PanelBox,
  type RgbaImage,
} from '@fit3/format';
import {
  decompile,
  picturesOf,
  sourceId,
  type DigitElement,
  type Element,
  type ImageElement,
} from '@fit3/project';

import { slugOf } from './names.ts';
import { centringOffset, TIME_DIGITS, type Bounds, type WidgetStyle } from './widget-style.ts';

const isDigitOf = (source: number) => (element: Element) =>
  element.kind === 'digit' && sourceId(element.source) === source;

function soleDigit(elements: readonly Element[], source: number): DigitElement | undefined {
  const [digit, ...others] = elements.filter(isDigitOf(source));
  return digit?.kind === 'digit' && others.length === 0 ? digit : undefined;
}

type TimePart = DigitElement | ImageElement;

function renamedPictures(parts: readonly TimePart[], name: string) {
  const stem = slugOf(name);
  const paths = new Set(parts.flatMap(picturesOf));
  return [...paths].map((path, i) => ({ path, file: `${stem}-${i}.png` }));
}

function boxOf(part: TimePart, pictures: ReadonlyMap<string, RgbaImage>): PanelBox | undefined {
  const picture = picturesOf(part).flatMap((path) => pictures.get(path) ?? [])[0];
  return picture && { x: part.x, y: part.y, width: picture.width, height: picture.height };
}

function boundsOf(parts: readonly TimePart[], pictures: ReadonlyMap<string, RgbaImage>) {
  const boxes = parts.flatMap((part) => boxOf(part, pictures) ?? []);
  const left = Math.min(PANEL_WIDTH, ...boxes.map((box) => box.x));
  const top = Math.min(PANEL_HEIGHT, ...boxes.map((box) => box.y));
  const right = Math.max(0, ...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(0, ...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top } satisfies Bounds;
}

/** The still pictures of `elements` between the hour and the minutes of `digits`: the time's colon. */
function separatorsOf(
  elements: readonly Element[],
  digits: readonly DigitElement[],
  pictures: ReadonlyMap<string, RgbaImage>
): ImageElement[] {
  const boxOfDigit = (source: number) => {
    const digit = digits.find((d) => sourceId(d.source) === source);
    return digit && boxOf(digit, pictures);
  };
  const hourUnits = boxOfDigit(DataSource.HourUnits);
  const minuteTens = boxOfDigit(DataSource.MinuteTens);
  if (!hourUnits || !minuteTens) return [];
  return elements.filter((element): element is ImageElement => {
    if (element.kind !== 'image' || element.source !== undefined) return false;
    const box = boxOf(element, pictures);
    return box !== undefined && isTimeSeparator(box, hourUnits, minuteTens);
  });
}

function movedPart(
  part: TimePart,
  id: string,
  { dx, dy }: { readonly dx: number; readonly dy: number },
  nameOf: (path: string) => string
): TimePart {
  const place = {
    id,
    x: part.x + dx,
    y: part.y + dy,
    ...(part.format ? { format: part.format } : {}),
  };
  return part.kind === 'digit'
    ? { kind: 'digit', source: part.source, images: part.images.map(nameOf), ...place }
    : { kind: 'image', image: nameOf(part.image), ...place };
}

/**
 * The time of stock face `bytes` in its style `style` (style0..N, often the same digits in another
 * colour) as a style named `name`, centred on the panel: its four digits and its colon. Throws when
 * its time is not exactly one digit sprite for each of the four time digits.
 */
export function stockDigitStyle(bytes: Uint8Array, name: string, style = 0): WidgetStyle {
  const { project, assets } = decompile(bytes, { skeleton: 0, style });
  const found = TIME_DIGITS.flatMap(({ source, id }) => {
    const digit = soleDigit(project.style, source);
    return digit ? [{ part: digit, id }] : [];
  });
  if (found.length !== TIME_DIGITS.length)
    throw new Error(`${name} has no four time digits to take`);
  const digits = found.map(({ part }) => part);
  const separators = separatorsOf(project.style, digits, assets).map((part, i) => ({
    part,
    id: i === 0 ? 'separator' : `separator ${i + 1}`,
  }));
  const parts = [...found, ...separators];
  const offset = centringOffset(
    boundsOf(
      parts.map(({ part }) => part),
      assets
    )
  );
  const renamed = renamedPictures(
    parts.map(({ part }) => part),
    name
  );
  const names = new Map(renamed.map(({ path, file }) => [path, file]));
  const nameOf = (path: string) => names.get(path) ?? path;
  const elements = parts.map(({ part, id }) => movedPart(part, id, offset, nameOf));
  const pictures = new Map(
    renamed.flatMap(({ path, file }): [string, RgbaImage][] => {
      const picture = assets.get(path);
      return picture ? [[file, picture]] : [];
    })
  );
  return { name, proof: 'watch', elements, pictures };
}
