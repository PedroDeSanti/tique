import type { Glyph, LvFont } from './text.ts';

/**
 * The ROM fonts the firmware draws Pair/Comp text with, as extracted by tools/emu/extract_fonts.py.
 * It holds Samsung glyph data: load it from a local, uncommitted file.
 */
export interface FontPack {
  format: 'fit3-fontpack';
  version: 1;
  firmware: string;
  /** Language pack the fonts came from (the MiSans fonts are per language). */
  lang: string;
  /** Whether the NAND (Roboto) fonts were available to the extractor. */
  nandFonts: boolean;
  /** "selector/pixelSize" of a font_N.bin binding → index into `fonts`; -1 = the firmware resolves it to NULL. */
  map: Record<string, number>;
  fonts: PackFont[];
}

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

/** One lv_font_t: metrics, glyphs by code point and kerning by "left,right" code points. */
export interface PackFont {
  lineHeight: number;
  baseLine: number;
  /** code point → [adv_w, box_w, box_h, ofs_x, ofs_y, bpp, base64 bitmap (LVGL packed, MSB first)]. */
  glyphs: Record<string, [number, number, number, number, number, number, string]>;
  /** "left,right" → advance delta. */
  kern: Record<string, number>;
  /** Index of the lv_font_t.fallback font, -1 for none. */
  fallback?: number;
  /** Rebuilt from the Roboto TTFs (tools/emu/roboto_fonts.py) for a NAND font the pack lacks; drawn, but approximate. */
  reconstructed?: boolean;
}

const decodeBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const cache = new WeakMap<PackFont, LvFont>();

/** Wrap a pack font as an LvFont, following its fallback chain like lv_font_get_glyph_dsc. */
export function packFont(pack: FontPack, index: number): LvFont {
  const packed = pack.fonts[index]!;
  const hit = cache.get(packed);
  if (hit) return hit;
  const glyphs = new Map<number, Glyph | null>();
  const fallback =
    packed.fallback !== undefined && packed.fallback >= 0
      ? packFont(pack, packed.fallback)
      : undefined;
  const font: LvFont = {
    lineHeight: packed.lineHeight,
    baseLine: packed.baseLine,
    glyph(cp) {
      let glyph = glyphs.get(cp);
      if (glyph === undefined) {
        const record = packed.glyphs[cp];
        glyph = record
          ? {
              adv: record[0],
              boxW: record[1],
              boxH: record[2],
              ofsX: record[3],
              ofsY: record[4],
              bpp: record[5],
              bitmap: decodeBase64(record[6]),
            }
          : null;
        glyphs.set(cp, glyph);
      }
      return glyph ?? fallback?.glyph(cp);
    },
    kern: (left, right) => packed.kern[`${left},${right}`] ?? 0,
  };
  cache.set(packed, font);
  return font;
}

/** 3x5 pixel shapes for the approximate font, one 15-bit row-major number per character (bit 14 = top left). */
const SHAPES: Record<string, number> = {
  '0': 0x7b6f,
  '1': 0x2c97,
  '2': 0x73e7,
  '3': 0x73cf,
  '4': 0x5bc9,
  '5': 0x79cf,
  '6': 0x79ef,
  '7': 0x7249,
  '8': 0x7bef,
  '9': 0x7bcf,
  A: 0x2bed,
  B: 0x6bae,
  C: 0x7927,
  D: 0x6b6e,
  E: 0x79e7,
  F: 0x79e4,
  G: 0x796f,
  H: 0x5bed,
  I: 0x7497,
  J: 0x126f,
  K: 0x5bad,
  L: 0x4927,
  M: 0x5fed,
  N: 0x6b6d,
  O: 0x2b6a,
  P: 0x6ba4,
  Q: 0x2b7b,
  R: 0x6bad,
  S: 0x388e,
  T: 0x7492,
  U: 0x5b6f,
  V: 0x5b6a,
  W: 0x5bfd,
  X: 0x5aad,
  Y: 0x5a92,
  Z: 0x72a7,
  '-': 0x01c0,
  ':': 0x0410,
  '.': 0x0002,
  '/': 0x12a4,
  '%': 0x52a5,
  '°': 0x5400,
  ',': 0x0014,
  "'": 0x2400,
};

/**
 * A monospace stand-in for a ROM font that is not available: 3x5 block letters scaled to `size` px.
 * Only the layout (advance, line height) is in the right ballpark; output using it is flagged approximate.
 */
export function approxFont(size: number): LvFont {
  const scale = Math.max(1, Math.floor(size / 7));
  const adv = 4 * scale;
  const glyphs = new Map<number, Glyph | undefined>();
  return {
    lineHeight: size,
    baseLine: Math.floor(size / 5),
    glyph(cp) {
      if (glyphs.has(cp)) return glyphs.get(cp);
      const ch = String.fromCodePoint(cp).toUpperCase();
      const shape = SHAPES[ch];
      let glyph: Glyph | undefined;
      if (cp === 0x20)
        glyph = { adv, boxW: 0, boxH: 0, ofsX: 0, ofsY: 0, bpp: 1, bitmap: new Uint8Array() };
      else if (shape !== undefined || cp > 0x20) {
        const bw = 3 * scale;
        const bh = 5 * scale;
        const bitmap = new Uint8Array((bw * bh + 7) >> 3);
        for (let y = 0; y < bh; y++)
          for (let x = 0; x < bw; x++) {
            const on =
              shape === undefined
                ? x === 0 || y === 0 || x === bw - 1 || y === bh - 1
                : (shape >> (14 - (Math.floor(y / scale) * 3 + Math.floor(x / scale)))) & 1;
            const bit = y * bw + x;
            if (on) bitmap[bit >> 3]! |= 0x80 >> (bit & 7);
          }
        glyph = { adv, boxW: bw, boxH: bh, ofsX: 0, ofsY: 0, bpp: 1, bitmap };
      }
      glyphs.set(cp, glyph);
      return glyph;
    },
    kern: () => 0,
  };
}
