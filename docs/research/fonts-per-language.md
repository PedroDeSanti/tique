# Fonts per language

Research only. Nothing was sent to a band. All evidence comes from the R390XXU0AZA3 firmware, its 69 language packs (`fit3-archive/firmware/R390XXU0AZA3/languages/`), the 100 stock faces (`fit3-archive/stock/`) and `tools/emu`.

**Verdict:** only selector 0 (MiSans) depends on the language, and only through **which glyphs exist**. Every pack has the same font sizes, the same firmware line height and baseline, and the same Latin and digit bitmaps; ja at 24 px is the one exception. The band draws the strings from the face's `font_<lang>.bin` table in the glyphs of the band's language pack. A face carries tables for 8 languages at most, and every other language falls back to `font_en.bin`. Tique therefore needs a font pack for each of those 8 table languages, not 69, plus a glyph-coverage check for the text it writes.

Markers: **[measured]** = computed here from the files, **[emu]** = run in `tools/emu` on the real firmware code, **[docs]** = prior art, not re-derived here.

## 1. How the band picks fonts and strings

1. The band keeps one pack, chosen by its system language. The language byte at `0x200fafe0` indexes a table of the 69 packs at `0x2c30d1ec`, and the firmware unzips the chosen `language_<code>.res` to `/user/language.res` and loads it. [docs] `prior-art-ext/fit3-toolkit/src/watch/kblang.py:6`, `src/assets/lvlang.py`; [emu] `fit3emu.Watch.boot` writes `lang_byte` and calls `lang_load`.
2. A face's `font_N.bin` is a binding (selector, pixel size), not a font. `font_for_style` resolves it:
   - Selector 0 is MiSans, taken **from the loaded language pack**.
   - Selectors 1–5 and 7–12 are fonts compiled into ROM, and some sizes of 1, 2, 3 and 15 load Roboto/LED from NAND. None of these depend on the language. [emu] I extracted all 69 packs: every binding on selectors other than 0 resolves to identical glyph data in all of them.
   - Selectors 6, 13 and 14, and unsupported sizes, fall back to MiSans 30. That fallback is language-dependent (384 such bindings). [emu]
3. Weekday names, month names, AM/PM and labels **come from the face**, from the string table `font_<lang>.bin`. The firmware opens `font_<its language code>.bin` and falls back to `font_en.bin`. [docs] `prior-art/fitface-studio/docs/bin-format.md:333-337`. Numbers are formatted by the firmware, and they are drawn from the pack's digit glyphs, or from a face-supplied digit string in Comp parts.
4. Stock faces carry tables only for `en` (79 faces), `it` (70), `cn0` (69, zh_rCN), `cn2` (69, zh_rTW and zh_rHK), `pt_rPT` (69), `fr` (68), `ja` (68) and `ko` (68). [measured] On the other 61 languages the band draws the **English strings with that language's MiSans**.

## 2. What the packs carry

Every pack has 32 fonts with the same key→size map [measured]. Keys 0–18 are 68, 56, 48, 46, 44, 40, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 12 and 10 px. Keys 19–31 are a second set (68…18 px, plus one extra 28) that the face resolver never picks. Selector 0 maps sizes 10, 12, 16, 18, 20, 22, 24, 26, 28, 32, 34, 36, 40, 44 and 48 to keys 18…2; any other size goes to key 9 (30 px). The shipped `fontpack.json` fonts 0–15 match these keys bitmap for bitmap. [measured]

Each font is **subset to the characters that its pack's own UI strings use at that size**. Every pack also carries a few glyphs of every script, enough to spell each language's name in the language picker. The fonts are therefore small (largest font: 243 code points in Latin packs, up to 992 in zh_rTW). Which ASCII letters exist at a given size depends on the pack.

### Per script family

Counts are distinct code points over all 32 fonts of the pack [measured]. "Baseline" is what every pack carries anyway (about 46 Han, 41 Hangul, 38 Arabic, 30 Cyrillic, 7 Greek, 6 Thai: the language names).

| Family | Packs | Own-script glyphs | Notes |
|---|---|---|---|
| Latin, basic | all 69 | ASCII letters + digits (92 printable) | Bitmaps are identical across packs wherever the glyph exists. Most symbols (`$ & @ < > [ ] ^ { } \|`) are missing at most sizes in every pack. |
| Latin, extended | vi 94; sk 40, cs 38, is 37, fr/lv 35, pt 32–33, pl 32, hu 31 … en 17 | accented letters | en at 16 px has no `°`. The accented letters in fr/it/pt tables exist only in those packs. |
| Cyrillic | ru 68, uk 70, bg 65, be 69, kk 76, ky 71, mk 70, mn 69, tg 68 | about 65–76 | Only these packs. In all other packs Cyrillic is just the baseline 30. |
| Greek / Hebrew / Armenian / Georgian | el 65 / iw 31 / hy 81 / ka 33 | own script | Same pattern. |
| Arabic | ar 195, fa 181, ur 162 | contextual forms included | RTL. No stock face has an Arabic table, so these bands draw the en strings. |
| Indic | hi 71 + 112 PUA, mr 114 + 224 PUA, bn 70–74 + 116–122 PUA | pre-shaped conjuncts in the Private Use Area | You cannot type text for these from Unicode alone, because the firmware's shaper maps it to PUA. |
| Thai | th 63 | | |
| CJK | ja 673 Han + 141 kana; zh_rCN 1061, zh_rHK 1066, zh_rTW 1125 Han; ko 629 Hangul | only the characters the UI uses | Not full sets. Stock CJK tables still draw cleanly (§3). |

### Same font id, same metrics?

[measured, emu, over all 69 extracted packs]

| Property | Same in all 69 packs? |
|---|---|
| Size per key | yes |
| Firmware `lineHeight` / `baseLine` of every selector 0 font | **yes**. The `ascent`/`descent` in a pack's header vary with the subset, but the firmware does not use them for line metrics. Vertical layout is therefore language-independent. |
| Digit glyphs `0–9 :` | yes, except **ja at 24 px**. The bitmaps are identical, but the advance is 13 instead of 14 for every digit except `1`. On the emulator, face 00069 draws `12/28` 1–2 px narrower and shifted (336 px differ, ko 0 px). [emu] |
| Letter glyphs that exist in both packs | yes (same bitmap and advance) |
| Which letters exist | **no**. At 32 px, en lacks `G J K Q V X Y Z j z`, while ru, ar, ko, zh, etc. lack `B C L b c f g k v w x` and more. Other sizes vary mainly in punctuation (`! ? & [ ]`). |
| Kerning | none in the selector 0 fonts |

## 3. Impact on faces

- 68 of the 100 stock faces draw text with selector 0; across all tables they use 13 sizes, most often 24, 36, 22 and 20 px.
- For each face, language and selector 0 widget, I checked every character the widget can draw (from the table that language reads) against that pack's font at that size. The check came back clean for all 69 languages. The one exception, face 00058 in ja/ko (`週`/`주` at 18 px), is probably an over-approximation in my item ranges. [measured] **Samsung picked stock strings and sizes that every pack covers**, so stock faces look the same in every language apart from the strings and the ja@24 digits.
- **Custom text is where it breaks.** An English string drawn at a size its pack never used shows boxes on the band; bin-format.md records a real-band test where missing glyphs drew as boxes. Example: `JAZZ` at MiSans 32 shows boxes even in English, and `Back` at 32 px shows boxes on a Russian, Arabic or Korean band, because those bands draw the en table with their own pack.
- `extract_fonts.py` probes only `CHARS` (Latin, Latin Extended-A, a few symbols), so a ja/ko/zh font pack made with it today would contain **no CJK glyphs**.

## 4. Recommendations (ranked)

1. **Glyph-coverage validation for selector 0 text.** For every Pair/Comp string Tique writes, warn when a character is not drawn at that size: first in en, then in the packs that will draw that table (for `font_en.bin`, the 61 fallback languages). Ship a small, Samsung-free coverage table (`size → language → bitset over the needed code points`) instead of glyphs. Also suggest the sizes that cover the text, such as 24 or 36 px instead of 32. This prevents the only real failure we found.
2. **Per-language font packs for the 8 table languages only: en, fr, it, pt_rPT, ja, ko, zh_rCN and zh_rTW (zh_rHK reads the same `cn2` table but has its own pack).** First make `extract_fonts.py --lang` enumerate each font's own cmap instead of the fixed `CHARS`, so CJK and accented glyphs come out. Then publish them to the archive as `fonts/fontpack-<lang>.json`. Today's `fontpack.json` stays as the en default. The other 61 languages draw English strings with the same metrics, so they need only the coverage table from step 1.
3. **A preview-language picker** in the studio with those 8 languages and an "Other (English strings)" choice. It sets `render({ locale, fonts })` to the matching table and pack: `locale` already exists in `@fit3/render`, so only the `cn0`/`cn2` codes need mapping. The picker lazy-loads the pack, and CJK packs are larger (raw `.res` files: about 0.4 MB for en, 0.9–1.35 MB for ko/ja/zh).
4. **Do not ship 69 packs.** Layout metrics are identical, and Latin and digit glyphs are identical wherever present (ja@24 digits aside). A full set would add MBs of Samsung data for no visible difference beyond what step 1 already catches.
5. **If Tique ever authors string tables:** write `font_en.bin` always, and add others only for the 8 codes above. Keep them to characters that the matching pack covers at the chosen size. Arabic, Indic, Thai and Cyrillic text cannot reach a band through a face table today, because no such table is read; [hypothesis] the firmware would ignore a `font_ru.bin`. This should be verified in the emulator before any UI is built on it.

## 5. Not verified

- The `font_<code>.bin` → `font_en.bin` fallback rule and the code names (`cn0`, `cn2`) come from prior art, not from my own disassembly.
- The emulator run of 00069 in ja showed only the digit shift, not Japanese weekday text. Either the table switch is not exercised in that emulator path, or that widget is hidden in style 0. I did not chase it.
- The coverage check approximates each dictionary widget's reachable items as `base … base+7` for weekdays and `base … base+12` otherwise.
- Scratch scripts and data (not committed): `/tmp/claude-1000/-home-santi-Code-SamsungFit/3b8ef1ca-f3de-408e-b42e-eb538febd64c/scratchpad/` (`scan.py`, `scan2.py`, `cover2.py`, `uses.ts`, `inter.py`, `research-fonts/packs/*.json` for all 69 languages).
