/**
 * The ROM font pack (Samsung's glyphs, extracted from the firmware; never committed here): from the
 * fit3-archive mirror or the dev server's `/api/fontpack`, else from a file the user picks.
 *
 * @module
 */

import { asFontPack, type FontPack } from '@fit3/render';

import { fetchFirst, sourcesOf } from './sources.ts';

/** The archived or the dev server's font pack. Throws when neither has one. */
export async function fetchFontPack(): Promise<FontPack> {
  return asFontPack(await (await fetchFirst(sourcesOf('fonts/fontpack.json', 'fontpack'))).json());
}

/** The font pack in `file`. */
export async function readFontPack(file: Blob): Promise<FontPack> {
  return asFontPack(JSON.parse(await file.text()));
}
