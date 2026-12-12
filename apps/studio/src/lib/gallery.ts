/**
 * The widget gallery: the styles offered for each widget. The time comes from the dot font, then
 * from stock faces' digit sets; the other widgets from ROM text and, for the battery and steps, a
 * progress line. A style is tried on the face in its widget's slot, or the first free spot below
 * it. A stock face's time is only fetched once it is picked: the gallery shows it from the
 * archive's pictures until then.
 *
 * @module
 */

import { errorMessage, type Face } from '@fit3/format';
import type { Project } from '@fit3/project';
import { render, type Area } from '@fit3/render';

import { DOT_LOOKS, dotDigitStyle } from './dot-digits.ts';
import { removed, type Revision } from './edit.ts';
import { boxAround } from './layers.ts';
import { placementOffset } from './placement.ts';
import { resizedStyle } from './resize.ts';
import { stockDigitStyle } from './stock-digits.ts';
import { fetchStock, type StockTime, type StockTimeLook } from './stock.ts';
import { tryStyle, type AddableTrial, type RefusedTrial } from './style-trial.ts';
import { progressStyles, textStyles } from './text-styles.ts';
import { movedStyle, type Proof, type WidgetKind, type WidgetStyle } from './widget-style.ts';

/** A style of the gallery, named before it is ready: a stock face's digits are fetched first. */
export interface GalleryEntry {
  readonly name: string;
  readonly proof: Proof;
  readonly note?: string;
  readonly load: () => Promise<WidgetStyle>;
}

/** `style` as a gallery entry, ready without fetching anything. */
export const ready = (style: WidgetStyle): GalleryEntry => ({
  name: style.name,
  proof: style.proof,
  note: style.note,
  load: () => Promise.resolve(style),
});

const fetchFailed = (name: string) => (e: unknown) => {
  throw new Error(`${name} could not be fetched: ${errorMessage(e)}`);
};

/** Stock face `face`'s time in its look `look`, fetched when it is loaded. */
export const stockTimeEntry = (face: StockTime, look: StockTimeLook): GalleryEntry => ({
  name: face.name,
  proof: 'watch',
  load: () =>
    fetchStock(face.id).then(
      (bytes) => stockDigitStyle(bytes, face.name, look.style),
      fetchFailed(face.name)
    ),
});

/**
 * The gallery's styles for `widget` on `face` that are ready at once, the most proven on the watch
 * first, text and progress lines in `color`; the stock faces' times come after these
 * (`stockTimeEntry`).
 */
export function galleryOf(widget: WidgetKind, face: Face, color?: string): GalleryEntry[] {
  if (widget === 'time') return DOT_LOOKS.map((look) => ready(dotDigitStyle(look)));
  return [...progressStyles(widget, color), ...textStyles(face, widget, color)].map(ready);
}

const takenByFace = new WeakMap<Face, Area[]>();

function takenAreas(face: Face): Area[] {
  const cached = takenByFace.get(face);
  if (cached) return cached;
  const taken = render(face).boxes.filter((box) => box !== null);
  takenByFace.set(face, taken);
  return taken;
}

/** A gallery entry loaded and tried on the face: the trial, with the style it placed when it went through. */
export type TriedEntry = (AddableTrial & { readonly style: WidgetStyle }) | RefusedTrial;

/** A gallery entry's trial, and the entry and project on screen it was tried on. */
export interface TrialOf {
  readonly entry: GalleryEntry;
  readonly from: Project;
  readonly tried: TriedEntry;
}

/**
 * `trial` while it is of `entry` on `project`, else nothing: a trial of a card since recoloured, or
 * on a face since changed, is never shown or added.
 */
export const currentTrial = (trial: TrialOf | undefined, entry: GalleryEntry, project: Project) =>
  trial?.entry === entry && trial.from === project ? trial : undefined;

/**
 * The style placed by what `placing` makes of it, where it is drawn and the trial that drew it,
 * compiled onto `revision`.
 */
function placed(
  revision: Revision,
  style: WidgetStyle,
  placing: (drawn: Area, centred: AddableTrial) => WidgetStyle
): TriedEntry {
  const centred = tryStyle(revision, style);
  if (!centred.ok) return centred;
  const drawn = boxAround(render(centred.face).boxes.filter((_, i) => centred.added.includes(i)));
  if (!drawn) return { ...centred, style };
  const moved = placing(drawn, centred);
  const trial = tryStyle(revision, moved);
  return trial.ok ? { ...trial, style: moved } : trial;
}

/**
 * `entry` of `widget`'s gallery loaded and compiled onto the face of `revision`: in its place, or
 * instead of the layers at `replacing`, resized into the box they are drawn in.
 */
export async function tryEntry(
  entry: GalleryEntry,
  widget: WidgetKind,
  revision: Revision,
  replacing: readonly number[] = []
): Promise<TriedEntry> {
  try {
    const style = await entry.load();
    const replaced =
      replacing.length > 0
        ? boxAround(render(revision.face).boxes.filter((_, i) => replacing.includes(i)))
        : undefined;
    if (!replaced)
      return placed(revision, style, (drawn) =>
        movedStyle(style, placementOffset(widget, drawn, takenAreas(revision.face)))
      );
    return placed(removed(revision, replacing), style, (drawn, centred) =>
      resizedStyle(style, centred, { from: drawn, to: replaced })
    );
  } catch (e) {
    return { ok: false, problems: [errorMessage(e)] };
  }
}
