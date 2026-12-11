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
 * The MiSans (selector 0) sizes the firmware draws from a font of that very size; any other size
 * falls back to MiSans 30, and MiSans never resolves to no font (docs/research/fonts-per-language.md).
 */
export const MISANS_SIZES: readonly number[] = [
  10, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48,
];

const MISANS = 0;

/** The most bindings a stock face carries, so the most a compiled face may. */
const MAX_FONT_BINDINGS = 5;

const ROLE = 'WF_TEXT';

const FAMILIES: Readonly<Record<number, string>> = {
  0: 'MiSans',
  1: 'Roboto',
  2: 'Roboto Bold',
  3: 'Roboto Medium',
};

/** A ROM font by its name for people: "MiSans 24", "Roboto Medium 16", "Font 9 20". */
export const fontName = (selector: number, size: number) =>
  `${FAMILIES[selector] ?? `Font ${selector}`} ${size}`;

const isNewMiSans = (bound: readonly FontBindingEntry[], selector: number, size: number) =>
  selector === MISANS &&
  MISANS_SIZES.includes(size) &&
  !bound.some((b) => b.selector === selector && b.pixelSize === size);

/**
 * Bind every MiSans size `project`'s text asks for that `face` does not bind yet, as font_N.bin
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
    if (!isNewMiSans(bound, selector, size)) continue;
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
      `text needs ${bound.length} fonts, but a face may bind at most ${MAX_FONT_BINDINGS}: use fewer sizes (${bound.map((b) => fontName(b.selector, b.pixelSize)).join(', ')})`,
    ];
  const last = face.entries.findLastIndex((e) => e.kind === 'fontBinding');
  face.entries.splice(last + 1, 0, ...bound.slice(bindings.size));
  for (const entry of face.entries) if (entry.kind === 'style') entry.fontCount = bound.length;
  return [];
}
