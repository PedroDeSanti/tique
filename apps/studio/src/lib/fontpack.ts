/**
 * The ROM font pack (`packages/render/data/fontpack.json`, Samsung glyphs, never committed or
 * bundled): from the dev server's `/api/fontpack` when it exists, else from a file the user picks.
 *
 * @module
 */

import type { FontPack } from '@fit3/render';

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

/** The dev server's font pack, or `undefined` when there is none (production, or not extracted). */
export async function fetchDevFontPack(): Promise<FontPack | undefined> {
  if (!import.meta.env.DEV) return undefined;
  const res = await fetch('/api/fontpack').catch(() => undefined);
  return res?.ok ? asFontPack(await res.json()) : undefined;
}

/** The font pack in `file`. */
export async function readFontPack(file: Blob): Promise<FontPack> {
  return asFontPack(JSON.parse(await file.text()));
}
