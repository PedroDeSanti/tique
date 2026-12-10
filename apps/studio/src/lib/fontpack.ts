/**
 * The ROM font pack (Samsung's glyphs, extracted from the firmware; never committed here): from the
 * fit3-archive mirror or the dev server's `/api/fontpack`, else from a file the user picks.
 *
 * @module
 */

import type { FontPack } from '@fit3/render';

import { fetchFirst, sourcesOf } from './sources.ts';

/** Check that `json` looks like a font pack, and type it. Throws otherwise. */
export function asFontPack(json: unknown): FontPack {
  if (!isFontPack(json)) {
    throw new Error('not a fit3 font pack (expected format "fit3-fontpack", version 1)');
  }
  return json;
}

function isFontPack(json: unknown): json is FontPack {
  return (
    typeof json === 'object' &&
    json !== null &&
    'format' in json &&
    json.format === 'fit3-fontpack' &&
    'version' in json &&
    json.version === 1 &&
    'map' in json &&
    typeof json.map === 'object' &&
    'fonts' in json &&
    Array.isArray(json.fonts)
  );
}

/** The archived or the dev server's font pack. Throws when neither has one. */
export async function fetchFontPack(): Promise<FontPack> {
  return asFontPack(await (await fetchFirst(sourcesOf('fonts/fontpack.json', 'fontpack'))).json());
}

/** The font pack in `file`. */
export async function readFontPack(file: Blob): Promise<FontPack> {
  return asFontPack(JSON.parse(await file.text()));
}
