/**
 * The widget gallery: the styles offered for each widget, in order of how far they are proven on
 * the watch. The time comes first from stock faces' digit sets, then from the dot font; the other
 * widgets from ROM text and, for the battery and steps, a progress line. A style is tried on the
 * face in its widget's slot, or the first free spot below it.
 *
 * @module
 */

import { errorMessage, type Face } from '@fit3/format';
import { render, type Area } from '@fit3/render';

import { DOT_LOOKS, dotDigitStyle } from './dot-digits.ts';
import type { Revision } from './edit.ts';
import { boxAround } from './layers.ts';
import { placementOffset } from './placement.ts';
import { STOCK_DIGIT_FACES, stockDigitStyle } from './stock-digits.ts';
import { fetchStock } from './stock.ts';
import { tryStyle, type Trial } from './style-trial.ts';
import { progressStyles, textStyles } from './text-styles.ts';
import { movedStyle, type Proof, type WidgetKind, type WidgetStyle } from './widget-style.ts';

/** A style of the gallery, named before it is ready: a stock face's digits are fetched first. */
export interface GalleryEntry {
  readonly name: string;
  readonly proof: Proof;
  readonly load: () => Promise<WidgetStyle>;
}

const ready = (style: WidgetStyle): GalleryEntry => ({
  name: style.name,
  proof: style.proof,
  load: () => Promise.resolve(style),
});

const fetchFailed = (name: string) => (e: unknown) => {
  throw new Error(`${name} could not be fetched: ${errorMessage(e)}`);
};

function timeEntries(): GalleryEntry[] {
  const stock = STOCK_DIGIT_FACES.map(({ id, name }): GalleryEntry => ({
    name,
    proof: 'watch',
    load: () => fetchStock(id).then((bytes) => stockDigitStyle(bytes, name), fetchFailed(name)),
  }));
  return [...stock, ...DOT_LOOKS.map((look) => ready(dotDigitStyle(look)))];
}

/** The gallery's styles for `widget` on `face`, the most proven on the watch first. */
export function galleryOf(widget: WidgetKind, face: Face): GalleryEntry[] {
  if (widget === 'time') return timeEntries();
  return [...progressStyles(widget), ...textStyles(face, widget)].map(ready);
}

const takenByFace = new WeakMap<Face, Area[]>();

function takenAreas(face: Face): Area[] {
  const cached = takenByFace.get(face);
  if (cached) return cached;
  const taken = render(face).boxes.filter((box) => box !== null);
  takenByFace.set(face, taken);
  return taken;
}

/** A gallery entry loaded and tried on the face: the style, placed, when it loaded, and the trial. */
export interface TriedEntry {
  readonly style: WidgetStyle | undefined;
  readonly trial: Trial;
}

function placed(widget: WidgetKind, revision: Revision, style: WidgetStyle): TriedEntry {
  const centred = tryStyle(revision, style);
  if (!centred.ok) return { style, trial: centred };
  const drawn = boxAround(render(centred.face).boxes.filter((_, i) => centred.added.includes(i)));
  if (!drawn) return { style, trial: centred };
  const offset = placementOffset(widget, drawn, takenAreas(revision.face));
  const moved = movedStyle(style, offset);
  return { style: moved, trial: tryStyle(revision, moved) };
}

/** `entry` of `widget`'s gallery loaded and compiled onto the face of `revision`, in its place. */
export async function tryEntry(
  entry: GalleryEntry,
  widget: WidgetKind,
  revision: Revision
): Promise<TriedEntry> {
  try {
    return placed(widget, revision, await entry.load());
  } catch (e) {
    return { style: undefined, trial: { ok: false, problems: [errorMessage(e)] } };
  }
}
