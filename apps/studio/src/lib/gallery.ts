/**
 * The widget gallery: the styles offered for each widget, in order of how far they are proven on
 * the watch. The time comes first from stock faces' digit sets, then from the dot font; the other
 * widgets from ROM text and, for the battery and steps, a progress line.
 *
 * @module
 */

import { errorMessage, type Face } from '@fit3/format';
import type { Element, Project } from '@fit3/project';
import type { Area, FontPack } from '@fit3/render';

import { DOT_LOOKS, dotDigitStyle } from './dot-digits.ts';
import { boxAround } from './layers.ts';
import { STOCK_DIGIT_FACES, stockDigitStyle } from './stock-digits.ts';
import { fetchStock } from './stock.ts';
import { tryStyle, type Trial } from './style-trial.ts';
import { layerThumbnail, thumbnailIn, type Thumbnail } from './thumbnails.ts';
import { progressStyles, textStyles } from './text-styles.ts';
import type { Proof, WidgetKind, WidgetStyle } from './widget-style.ts';

/** A style of the gallery, named before it is ready: a stock face's digits are fetched first. */
export interface GalleryEntry {
  readonly name: string;
  readonly proof: Proof;
  readonly load: () => Promise<WidgetStyle | undefined>;
}

const stockStyles = new Map<number, Promise<WidgetStyle | undefined>>();

/** The digits of stock face `id`, fetched and decompiled once. */
function stockDigits(id: number, name: string): Promise<WidgetStyle | undefined> {
  const style = stockStyles.get(id) ?? fetchStock(id).then((bytes) => stockDigitStyle(bytes, name));
  stockStyles.set(id, style);
  void style.catch(() => stockStyles.delete(id));
  return style;
}

const ready = (style: WidgetStyle): GalleryEntry => ({
  name: style.name,
  proof: style.proof,
  load: () => Promise.resolve(style),
});

function timeEntries(): GalleryEntry[] {
  const stock = STOCK_DIGIT_FACES.map(({ id, name }): GalleryEntry => ({
    name,
    proof: 'watch',
    load: () => stockDigits(id, name),
  }));
  return [...stock, ...DOT_LOOKS.map((look) => ready(dotDigitStyle(look)))];
}

/** The gallery's styles for `widget` on `face`, the most proven on the watch first. */
export function galleryOf(widget: WidgetKind, face: Face): GalleryEntry[] {
  if (widget === 'time') return timeEntries();
  return [...progressStyles(widget), ...textStyles(face, widget)].map(ready);
}

/** Where a progress line draws at most, as the renderer gives lines no box of their own. */
function lineArea(element: Element): Area | null {
  if (element.kind !== 'rule') return null;
  const above = element.thickness >> 1;
  const below = (element.thickness - 1) >> 1;
  return {
    x1: Math.min(element.x, element.x2),
    y1: Math.min(element.y, element.y2) - above,
    x2: Math.max(element.x, element.x2),
    y2: Math.max(element.y, element.y2) + below,
  };
}

/** `style` as it draws on the face `trial` made, cropped to it, for the gallery to show. */
export function previewOf(
  trial: Extract<Trial, { ok: true }>,
  style: WidgetStyle,
  fonts: FontPack | undefined
): Thumbnail | null {
  const drawn = layerThumbnail(trial.face, false, fonts, trial.added);
  const lines = boxAround(style.elements.map(lineArea));
  return drawn ?? (lines ? thumbnailIn(trial.face, fonts, trial.added, lines) : null);
}

/** A gallery entry loaded and tried on the face: the style, when it loaded, and the trial. */
export interface TriedEntry {
  readonly style: WidgetStyle | undefined;
  readonly trial: Trial;
}

const refusal = (problem: string): TriedEntry => ({
  style: undefined,
  trial: { ok: false, problems: [problem] },
});

/** `entry` loaded and compiled onto `face`, the face on screen of `project`. */
export async function tryEntry(
  entry: GalleryEntry,
  project: Project,
  face: Face
): Promise<TriedEntry> {
  try {
    const style = await entry.load();
    if (!style) return refusal(`${entry.name} has no four time digits to take`);
    return { style, trial: tryStyle(project, face, style) };
  } catch (e) {
    return refusal(`${entry.name} could not be fetched: ${errorMessage(e)}`);
  }
}
