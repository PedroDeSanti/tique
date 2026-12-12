/**
 * Compares render() with firmware-emulator goldens (tools/emu/goldens.py). The goldens, the font pack and the faces are
 * Samsung data and live outside git: every case skips cleanly when its inputs are missing.
 *
 * @module
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  aod,
  DataSource,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  parse,
  styles,
  WidgetType,
  type CompWidget,
  type Face,
  type Widget,
} from '../../format/src/index.ts';
import type { Area } from '../src/core.ts';
import { render, type FontPack, type RenderOptions } from '../src/index.ts';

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

/** Sources from Steps on are health data; the ones before are clock fields. */
const HEALTH: number = DataSource.Steps;
/** With a data dir (or FIT3_REQUIRE_GOLDENS=1) the corpus is set up here: a missing input fails instead of skipping. */
const REQUIRE = process.env.FIT3_REQUIRE_GOLDENS === '1' || existsSync(GOLDENS);
const cases: Case[] = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'));
const fonts: FontPack | undefined = existsSync(PACK)
  ? JSON.parse(readFileSync(PACK, 'utf8'))
  : undefined;

/** Share of pixels that differ at all, and that differ by more than 1 step in any 5/6/5 channel. Masked pixels are skipped. */
export function compare(
  a: Uint16Array,
  b: Uint16Array,
  mask?: Uint8Array
): { exact: number; loose: number } {
  let exact = 0;
  let loose = 0;
  for (let i = 0; i < a.length; i++) {
    if (mask?.[i]) continue;
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;
    exact++;
    const d = (s: number, m: number) => Math.abs(((x >> s) & m) - ((y >> s) & m));
    if (d(11, 31) > 1 || d(5, 63) > 2 || d(0, 31) > 1) loose++;
  }
  return { exact: (100 * exact) / a.length, loose: (100 * loose) / a.length };
}

/**
 * Pixels the emulator cannot reproduce for `widgets` (text widgets), set to 1.
 *
 * The emulator lacks the NAND fonts, so the firmware drew text bound to them with LVGL's default font, laid out
 * differently; and text after a failed wf_render shows the emulator's leftover health values, not ours. Mask everywhere
 * such a label's box can be: find its text by re-rendering it in another colour, then take every w×h box that contains
 * that text, grown by 4 px (line_height / 4 overflow, AA). The rest is matched tightly.
 */
function nullFontMask(
  face: Face,
  opts: RenderOptions,
  frame: Uint16Array,
  widgets: Widget[]
): Uint8Array {
  const mask = new Uint8Array(frame.length);
  const fill = ({ x1, y1, x2, y2 }: Area) => {
    const [l, r] = [Math.max(0, x1), Math.min(PANEL_WIDTH, x2)];
    for (let y = Math.max(0, y1); y < Math.min(PANEL_HEIGHT, y2); y++)
      mask.fill(1, y * PANEL_WIDTH + l, y * PANEL_WIDTH + r);
  };
  for (const w of widgets) {
    if (!('font' in w)) continue;
    if (w.type === WidgetType.Comp && w.rotation) {
      fill(turnedBox(w));
      continue;
    }
    w.color ^= 0xffffff;
    const alt = render(face, opts).rgb565;
    w.color ^= 0xffffff;
    let [x1, y1, x2, y2] = [PANEL_WIDTH, PANEL_HEIGHT, -1, -1];
    for (let i = 0; i < alt.length; i++) {
      if (alt[i] === frame[i]) continue;
      const x = i % PANEL_WIDTH;
      const y = (i - x) / PANEL_WIDTH;
      [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
    }
    if (x2 < 0) continue;
    fill({
      x1: x2 - w.width - 3,
      y1: y2 - w.height - 3,
      x2: x1 + w.width + 4,
      y2: y1 + w.height + 4,
    });
  }
  return mask;
}

/** Room around a turned label's box for its line_height / 4 overflow, the turn's AA and its 5 px area growth. */
const TURN_MARGIN = 16;

/** Everywhere a turned Comp's text can be: the bounding box of its grown box turned about its centre. */
function turnedBox(w: CompWidget): Area {
  const radians = (w.rotation / 10) * (Math.PI / 180);
  const [cx, cy] = [w.x + w.width / 2, w.y + w.height / 2];
  const [hw, hh] = [w.width / 2 + TURN_MARGIN, w.height / 2 + TURN_MARGIN];
  const corners = [
    [-hw, -hh],
    [hw, -hh],
    [-hw, hh],
    [hw, hh],
  ].map(([x, y]) => [
    cx + x! * Math.cos(radians) - y! * Math.sin(radians),
    cy + x! * Math.sin(radians) + y! * Math.cos(radians),
  ]);
  const xs = corners.map(([x]) => x!);
  const ys = corners.map(([, y]) => y!);
  return {
    x1: Math.floor(Math.min(...xs)),
    y1: Math.floor(Math.min(...ys)),
    x2: Math.ceil(Math.max(...xs)),
    y2: Math.ceil(Math.max(...ys)),
  };
}

/** The emulator's first timer round only starts the animation: after `rounds` rounds it shows frame rounds - 1. */
const animFrameAfter = (rounds: number) => Math.max(0, rounds - 1);

/**
 * Index of the first widget a failed wf_render (status != 0) never reached, or -1. The firmware stops at the first
 * NULL-font widget, so the widgets from there on never get health data.
 */
const firstWidgetCutOff = (status: number, widgets: Widget[], nullFont: (w: Widget) => boolean) =>
  status ? widgets.findIndex(nullFont) : -1;

/** PHOSPHOR faces match within one 565 step; stock faces on 99.8 % of the pixels outside masked NULL-font text. */
const looseLimit = (c: Case) => (c.name.startsWith('phosphor') ? 0 : 0.2);

function run(c: Case) {
  const face = parse(readFileSync(join(HERE, c.face)));
  const meta: { missingFonts: number[]; status: number } = JSON.parse(
    readFileSync(join(GOLDENS, `${c.name}.json`), 'utf8')
  );
  const raw = readFileSync(join(GOLDENS, `${c.name}.rgb565`));
  const golden = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const opts: RenderOptions = {
    style: c.style,
    aod: c.aod,
    time: c.time ?? '10:08:00',
    date: c.date,
    values: { hr: c.hr ?? 89, steps: c.steps ?? 3457, battery: c.battery ?? 75, kcal: c.kcal ?? 0 },
    animFrame: animFrameAfter(c.animFrame ?? 0),
    amPm: true,
    fonts,
  };
  const style = c.aod ? aod(face) : styles(face)[c.style ?? 0];
  const nullFont = (w: Widget) => 'font' in w && meta.missingFonts.includes(w.font);
  const failed = firstWidgetCutOff(meta.status, style?.widgets ?? [], nullFont);
  if (failed >= 0)
    for (const w of style!.widgets.slice(failed)) if (w.source >= HEALTH) w.source = 0xffff;
  const out = render(face, opts);
  const masked = (style?.widgets ?? []).filter(
    (w, k) => nullFont(w) || (failed >= 0 && k >= failed)
  );
  const mask = nullFontMask(face, opts, out.rgb565, masked);
  return { ...compare(out.rgb565, golden, mask), missing: meta.missingFonts.length > 0 };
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
      if (REQUIRE) throw new Error(`${c.name}: font pack, golden or face missing`);
      skip();
      return;
    }
    const r = run(c);
    rows.push(
      `${c.name.padEnd(26)} ${r.exact.toFixed(3).padStart(7)} % ${r.loose.toFixed(3).padStart(7)} %${r.missing ? '  (NAND font missing in golden)' : ''}`
    );
    expect(r.loose).toBeLessThanOrEqual(looseLimit(c));
  });
});
