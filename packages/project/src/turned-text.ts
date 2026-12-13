/**
 * Turned text: the firmware turns only a Comp (type 13), drawing its text into a canvas it turns
 * about the box's centre (0x2c107ee4). A project's turned text is one Comp part, numeric through the
 * dictionary's digits item or a dictionary item by value, the way stock turned Comps are built.
 *
 * @module
 */
import { WidgetType, type CompPart, type CompWidget, type Face } from '../../format/src/index.ts';
import { sourceOf, type TextElement } from './schema.ts';

/** The dictionary item that maps each digit to itself, which a numeric Comp part draws through. */
const DIGITS = '0123456789';

/**
 * The index of `face`'s dictionary item that is `DIGITS` in every locale table, or `undefined`
 * when there is none (stock skeletons keep one for their own Comps).
 */
export function digitsItemOf(face: Face): number | undefined {
  const tables = face.entries.filter((entry) => entry.kind === 'localeTable');
  const [first] = tables;
  if (!first) return undefined;
  const index = first.items.indexOf(DIGITS);
  return index >= 0 && tables.every((table) => table.items[index] === DIGITS) ? index : undefined;
}

/** A dictionary index that names no item: an unused Comp field. */
export const NO_ITEM = 0xffff;

/** A Comp part that draws nothing. */
export const EMPTY_PART: CompPart = {
  source: 0,
  prefix: NO_ITEM,
  suffix: NO_ITEM,
  base: NO_ITEM,
  numeric: 0,
  numberFormat: 0,
};

/** A Comp with no text yet, as a turned text starts before its fields are applied. */
export const blankComp = (): CompWidget => ({
  type: WidgetType.Comp,
  source: 0,
  globalIndex: 0,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  alignCode: 0,
  alignTarget: 0,
  parts: [EMPTY_PART, EMPTY_PART, EMPTY_PART, EMPTY_PART],
  color: 0,
  rotation: 0,
  font: 0,
  letterSpacing: 0,
  order: NO_ITEM,
});

/**
 * The one Comp part a turned text draws: its value through the dictionary's digits item when it is
 * numeric, else the dictionary item at its base plus the value, as stock turned Comps do.
 */
export function turnedTextPart(
  e: TextElement,
  source: number | undefined,
  digitsItem: number | undefined,
  problem: (m: string) => void
): CompPart | undefined {
  if (source === undefined) {
    problem('a turned text needs a source');
    return undefined;
  }
  if (e.dictionary !== undefined) return { ...EMPTY_PART, source, base: e.dictionary };
  if (digitsItem === undefined) {
    problem(`a turned number needs a "${DIGITS}" item in every locale table of the skeleton`);
    return undefined;
  }
  return { ...EMPTY_PART, source, base: digitsItem, numeric: 1, numberFormat: e.numberFormat };
}

const sameParts = (a: CompPart, b: CompPart) =>
  a.source === b.source &&
  a.prefix === b.prefix &&
  a.suffix === b.suffix &&
  a.base === b.base &&
  a.numeric === b.numeric &&
  a.numberFormat === b.numberFormat;

/** What of a text element a Comp gives when it is exactly a turned text as `turnedTextPart` builds one. */
export type TurnedTextFields = Pick<
  TextElement,
  'source' | 'numberFormat' | 'dictionary' | 'rotation'
>;

/**
 * The text fields of Comp `w` when compiling them back gives `w` byte for byte: turned, one part
 * with no prefix or suffix, no letter spacing and no part order;
 * `undefined` for any other Comp, which stays a kept widget.
 */
export function turnedTextOf(
  w: CompWidget,
  digitsItem: number | undefined
): TurnedTextFields | undefined {
  const [part, ...rest] = w.parts;
  const plain =
    w.rotation > 0 &&
    w.rotation < 3600 &&
    w.source === 0 &&
    w.letterSpacing === 0 &&
    w.order === NO_ITEM &&
    rest.every((other) => sameParts(other, EMPTY_PART)) &&
    part.prefix === NO_ITEM &&
    part.suffix === NO_ITEM &&
    part.source !== NO_ITEM &&
    part.base !== NO_ITEM &&
    (part.numeric === 1 ? part.base === digitsItem : part.numeric === 0 && part.numberFormat === 0);
  if (!plain) return undefined;
  return {
    source: sourceOf(part.source),
    numberFormat: part.numberFormat,
    ...(part.numeric === 1 ? {} : { dictionary: part.base }),
    rotation: w.rotation / 10,
  };
}
