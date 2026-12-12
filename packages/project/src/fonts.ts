// New font bindings for text in a size the skeleton does not bind (§4.2). A binding names a ROM
// font by selector and pixel size; the firmware loads a style's first `fontCount` bindings.
import {
  entryName,
  fontBindings,
  type Face,
  type FontBindingEntry,
} from '../../format/src/index.ts';
import type { Project } from './schema.ts';

/**
 * The ROM fonts the firmware draws from a font of that very size without the band's NAND fonts: by
 * selector, the family and its sizes. Any other size falls back to another size of the family, or,
 * for some Roboto sizes, to no font at all (docs/research/fonts-per-language.md).
 */
const EXACT_SIZES: readonly {
  readonly selector: number;
  readonly family: string;
  readonly sizes: readonly number[];
}[] = [
  {
    selector: 0,
    family: 'MiSans',
    sizes: [10, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48],
  },
  { selector: 1, family: 'Roboto', sizes: [12, 14, 16] },
  {
    selector: 2,
    family: 'Roboto Bold',
    sizes: [20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 42, 44, 48],
  },
  { selector: 3, family: 'Roboto Medium', sizes: [16] },
  { selector: 4, family: 'Roboto', sizes: [40] },
  { selector: 5, family: 'Roboto Condensed', sizes: [24, 38] },
  { selector: 7, family: 'Roboto Thin', sizes: [40] },
  { selector: 8, family: 'Roboto Black', sizes: [44] },
  { selector: 9, family: 'Roboto Bold Italic', sizes: [20, 24] },
  { selector: 10, family: 'Roboto Italic', sizes: [24] },
  { selector: 11, family: 'Roboto Medium', sizes: [30] },
  { selector: 12, family: 'Serif Bold', sizes: [34] },
];

/** A ROM font text may ask for, whether or not the skeleton binds it. */
export interface RomFont {
  readonly family: string;
  readonly selector: number;
  readonly size: number;
}

/** Every ROM font text may ask for, by family and then size. */
export const ROM_FONTS: readonly RomFont[] = EXACT_SIZES.flatMap(({ selector, family, sizes }) =>
  sizes.map((size) => ({ family, selector, size }))
).toSorted((a, b) => a.family.localeCompare(b.family) || a.size - b.size);

/** The most bindings a stock face carries, so the most a compiled face may. */
export const MAX_FONT_BINDINGS = 5;

const ROLE = 'WF_TEXT';

/** A ROM font's family by its selector: "MiSans", "Roboto Medium", "Font 15". */
export const fontFamily = (selector: number) =>
  EXACT_SIZES.find((font) => font.selector === selector)?.family ?? `Font ${selector}`;

/** The families of `ROM_FONTS`, each once: "MiSans", "Roboto", "Roboto Bold"… */
export const ROM_FAMILIES: readonly string[] = [...new Set(EXACT_SIZES.map((font) => font.family))];

/** A ROM font by its name for people: "MiSans 24", "Roboto Medium 16", "Font 15 32". */
export const fontName = (selector: number, size: number) => `${fontFamily(selector)} ${size}`;

const isNewRomFont = (bound: readonly FontBindingEntry[], selector: number, size: number) =>
  ROM_FONTS.some((font) => font.selector === selector && font.size === size) &&
  !bound.some((b) => b.selector === selector && b.pixelSize === size);

/**
 * Bind every ROM font `project`'s text asks for that `face` does not bind yet, as font_N.bin
 * entries after its own, and make every style load all of them. Selector byte 1 set and the other
 * selector bytes zero is how every stock binding reads (§4.2). Returns the problems: more bindings
 * than `MAX_FONT_BINDINGS`.
 */
export function bindFonts(face: Face, project: Project): string[] {
  const bindings = fontBindings(face);
  const template = bindings.get(0);
  if (!template) return [];
  const bound = [...bindings.values()];
  for (const element of [...project.style, ...project.aod]) {
    if (element.kind !== 'text' || element.font.binding !== undefined) continue;
    const { selector, size } = element.font;
    if (!isNewRomFont(bound, selector, size)) continue;
    bound.push({
      kind: 'fontBinding',
      path: template.path.replace(entryName(template.path), `font_${bound.length}.bin`),
      selector,
      role: ROLE,
      pixelSize: size,
      raw: new Uint8Array(template.raw.length),
    });
  }
  if (bound.length === bindings.size) return [];
  if (bound.length > MAX_FONT_BINDINGS)
    return [
      `text needs ${bound.length} fonts, but a face may bind at most ${MAX_FONT_BINDINGS}: use fewer fonts (${bound.map((b) => fontName(b.selector, b.pixelSize)).join(', ')})`,
    ];
  const last = face.entries.findLastIndex((e) => e.kind === 'fontBinding');
  face.entries.splice(last + 1, 0, ...bound.slice(bindings.size));
  for (const entry of face.entries) if (entry.kind === 'style') entry.fontCount = bound.length;
  return [];
}
