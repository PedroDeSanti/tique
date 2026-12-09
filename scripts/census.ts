// Prints every stock face's widgets and data sources, then ranks skeleton candidates.
// Usage: bun scripts/census.ts [--brief]   (needs corpus/stock from scripts/fetch-stock.ts)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aod,
  dataSourceName,
  entryName,
  DataSource as S,
  parse,
  styles,
  WidgetType,
  type StyleEntry,
  type Widget,
} from '../packages/format/src/index.ts';
import { CORPUS } from '../packages/project/node/index.ts';

const catalogue = join(CORPUS, 'catalogue.json');
const parsed: unknown = existsSync(catalogue) ? JSON.parse(readFileSync(catalogue, 'utf8')) : [];
const names = new Map<string, string>(
  Array.isArray(parsed) ? parsed.map((f: { id: string; name: string }) => [f.id, f.name]) : []
);

const sourcesOf = (w: Widget): number[] =>
  w.type === WidgetType.Comp
    ? w.parts.map((p) => p.source).filter((s) => s !== 0xffff)
    : [w.source];

const label = (w: Widget) => `${WidgetType[w.type]}(${sourcesOf(w).map(dataSourceName).join('+')})`;

/** Collapse repeats: "Sprite(HourTens) ×2". */
function summary(s: StyleEntry): string {
  const counts = new Map<string, number>();
  for (const w of s.widgets) counts.set(label(w), (counts.get(label(w)) ?? 0) + 1);
  return [...counts].map(([k, n]) => (n > 1 ? `${k}×${n}` : k)).join(' ');
}

const BAR = new Set([WidgetType.Rule, WidgetType.LineBar]);
const GAUGE = new Set([WidgetType.Arc, WidgetType.ImageArc]);
const NUMBER = new Set([WidgetType.Pair, WidgetType.Comp]);

/** What a style offers against the skeleton checklist. */
function checklist(s: StyleEntry) {
  const has = (types: Set<WidgetType> | null, ...src: number[]) =>
    s.widgets.some(
      (w) => (!types || types.has(w.type)) && sourcesOf(w).some((x) => src.includes(x))
    );
  const sprite = (...src: number[]) =>
    src.every((x) => s.widgets.some((w) => w.type === WidgetType.Sprite && w.source === x));
  return {
    hourSprites: sprite(S.HourTens, S.HourUnits) || sprite(S.Hour),
    minuteSprites: sprite(S.MinuteTens, S.MinuteUnits) || sprite(S.Minute),
    animation: s.widgets.some((w) => w.type === WidgetType.Animation),
    weekday: has(null, S.Weekday),
    day: has(null, S.Day, S.DayTens, S.DayUnits),
    month: has(null, S.Month, S.MonthTens, S.MonthUnits),
    hrNumber: has(NUMBER, S.HeartRate),
    stepsNumber: has(NUMBER, S.Steps),
    batteryNumber: has(NUMBER, S.Battery),
    batteryBar: has(BAR, S.Battery),
    batteryGauge: has(GAUGE, S.Battery),
    anyBar: s.widgets.some((w) => BAR.has(w.type)),
  };
}
type Check = ReturnType<typeof checklist>;
const WEIGHTS: Record<string, number> & Record<keyof Check, number> = {
  hourSprites: 3,
  minuteSprites: 3,
  animation: 2,
  weekday: 1,
  day: 1,
  month: 1,
  hrNumber: 2,
  stepsNumber: 2,
  batteryNumber: 2,
  batteryBar: 1.5,
  batteryGauge: 0.5,
  anyBar: 0.5,
};

const brief = process.argv.includes('--brief');
const ranked: { face: string; style: string; score: number; check: Check; aodOk: boolean }[] = [];
const files = existsSync(CORPUS) ? readdirSync(CORPUS).filter((f) => f.endsWith('.bin')) : [];
if (!files.length) throw new Error(`no containers in ${CORPUS}; run bun scripts/fetch-stock.ts`);

for (const file of files.toSorted()) {
  const id = /SM-R390_(\d{5})/.exec(file)?.[1] ?? file;
  const face = parse(new Uint8Array(readFileSync(join(CORPUS, file))));
  const a = aod(face);
  const aodCheck = a && checklist(a);
  const aodOk = !!aodCheck && aodCheck.hourSprites && aodCheck.minuteSprites;
  if (!brief) console.log(`\n${id} ${names.get(id) ?? ''}`);
  for (const s of [...styles(face), ...(a ? [a] : [])]) {
    const name = entryName(s.path).slice(0, -'.bin'.length);
    if (!brief) console.log(`  ${name.padEnd(6)} ${summary(s)}`);
    if (s === a) continue;
    const check = checklist(s);
    const score =
      Object.entries(check).reduce((n, [k, v]) => n + (v ? (WEIGHTS[k] ?? 0) : 0), 0) +
      (aodOk ? 1 : 0);
    ranked.push({ face: id, style: name, score, check, aodOk });
  }
}

ranked.sort((x, y) => y.score - x.score);
const max = Object.values(WEIGHTS).reduce((a, b) => a + b, 0) + 1;
console.log(`\nSkeleton ranking (best style per face, score out of ${max}):`);
const seen = new Set<string>();
for (const r of ranked) {
  if (seen.has(r.face) || seen.size >= 10) continue;
  seen.add(r.face);
  const yes = Object.entries(r.check)
    .filter(([, v]) => v)
    .map(([k]) => k);
  const no = Object.entries(r.check)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  console.log(
    `${r.score.toFixed(1).padStart(5)}  ${r.face} ${(names.get(r.face) ?? '').padEnd(22)} ${r.style}` +
      `  aodDigits:${r.aodOk ? 'yes' : 'no'}\n        has: ${yes.join(', ')}\n        lacks: ${no.join(', ')}`
  );
}
