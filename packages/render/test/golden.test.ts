// Compares render() with firmware-emulator goldens (tools/emu/goldens.py). The goldens, the font pack and the faces are
// Samsung data and live outside git: every case skips cleanly when its inputs are missing.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from '../../format/src/index.ts';
import { render, type FontPack } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', 'data');
const GOLDENS = join(DATA, 'goldens');
const PACK = join(DATA, 'fontpack.json');

interface Case {
  name: string;
  face: string;
  style?: number;
  aod?: boolean;
  time?: string;
  date?: string;
  hr?: number;
  steps?: number;
  battery?: number;
  kcal?: number;
  animFrame?: number;
}

const cases: Case[] = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'));
const fonts: FontPack | undefined = existsSync(PACK)
  ? JSON.parse(readFileSync(PACK, 'utf8'))
  : undefined;

/** Share of pixels that differ at all, and that differ by more than 1 step in any 5/6/5 channel. */
export function compare(a: Uint16Array, b: Uint16Array): { exact: number; loose: number } {
  let exact = 0;
  let loose = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;
    exact++;
    const d = (s: number, m: number) => Math.abs(((x >> s) & m) - ((y >> s) & m));
    if (d(11, 31) > 1 || d(5, 63) > 2 || d(0, 31) > 1) loose++;
  }
  return { exact: (100 * exact) / a.length, loose: (100 * loose) / a.length };
}

function run(c: Case) {
  const face = parse(readFileSync(join(HERE, c.face)));
  const meta: { missingFonts: number[] } = JSON.parse(
    readFileSync(join(GOLDENS, `${c.name}.json`), 'utf8')
  );
  const raw = readFileSync(join(GOLDENS, `${c.name}.rgb565`));
  const golden = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const out = render(face, {
    style: c.style,
    aod: c.aod,
    time: c.time ?? '10:08:00',
    date: c.date,
    values: { hr: c.hr ?? 89, steps: c.steps ?? 3457, battery: c.battery ?? 75, kcal: c.kcal ?? 0 },
    // the emulator's first timer round only starts the animation: after k rounds it shows frame k - 1
    animFrame: Math.max(0, (c.animFrame ?? 0) - 1),
    fonts,
  });
  return { ...compare(out.rgb565, golden), missing: meta.missingFonts.length > 0 };
}

const available = (c: Case) =>
  existsSync(join(GOLDENS, `${c.name}.rgb565`)) && existsSync(join(HERE, c.face));

describe('render() vs firmware goldens', () => {
  const rows: string[] = [];
  afterAll(() => {
    if (rows.length)
      console.log(`case                        exact≠    >1 step\n${rows.join('\n')}`);
  });
  it.for(cases)('$name', (c, { skip }) => {
    if (!fonts || !available(c)) {
      skip();
      return;
    }
    const r = run(c);
    rows.push(
      `${c.name.padEnd(26)} ${r.exact.toFixed(3).padStart(7)} % ${r.loose.toFixed(3).padStart(7)} %${r.missing ? '  (NAND font missing in golden)' : ''}`
    );
    // PHOSPHOR: exact within one 565 step; stock: 98 % of pixels, unless the golden itself lacks a ROM font
    const limit = c.name.startsWith('phosphor') ? 0 : r.missing ? 100 : 2;
    expect(r.loose).toBeLessThanOrEqual(limit);
  });
});
