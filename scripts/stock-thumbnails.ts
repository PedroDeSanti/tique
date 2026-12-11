// Writes the small files the studio shows stock faces with, so it need not fetch every .bin:
// - stock/previews/<id>.png: each face's store thumbnail (preview.bin, style 0)
// - stock/time.json: the faces whose time is four digit Sprites, with their styles that draw it
//   differently, as [{ id, name, styles: [{ style, colour }] }]
// - stock/time/<id>-<style>.png: that time at 10:08, cropped to the digits, on black; dark digits,
//   which black would hide, on the face's own background
// Usage: bun scripts/stock-thumbnails.ts [archive dir]   (default ../fit3-archive; needs corpus/stock)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DataSource,
  decodeRaster,
  parse,
  preview,
  styles,
  WidgetType,
  type Face,
  type RgbaImage,
  type StyleEntry,
} from '../packages/format/src/index.ts';
import { CORPUS, encodePng, stockPath } from '../packages/project/node/index.ts';
import { parseCatalogue } from '../packages/project/node/stock.ts';
import { render, type Area } from '../packages/render/src/index.ts';

const archive = resolve(process.argv[2] ?? join(import.meta.dirname, '../../fit3-archive'));
const stock = join(archive, 'stock');
mkdirSync(join(stock, 'previews'), { recursive: true });
mkdirSync(join(stock, 'time'), { recursive: true });

const TIME_SOURCES: readonly number[] = [
  DataSource.HourTens,
  DataSource.HourUnits,
  DataSource.MinuteTens,
  DataSource.MinuteUnits,
];

/** The indices of `style`'s four time digit Sprites, or `undefined` unless there is one of each. */
function timeDigits(style: StyleEntry): number[] | undefined {
  const found = TIME_SOURCES.map((source) =>
    style.widgets.flatMap((w, i) =>
      w.type === WidgetType.Sprite && w.source === source ? [i] : []
    )
  );
  return found.every((indices) => indices.length === 1) ? found.flat() : undefined;
}

function cropped(width: number, rgba: Uint8ClampedArray, area: Area): RgbaImage {
  const w = area.x2 - area.x1 + 1;
  const h = area.y2 - area.y1 + 1;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const start = ((area.y1 + y) * width + area.x1) * 4;
    data.set(rgba.subarray(start, start + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/** The time of style `index` cropped to its digits, drawn alone or with all the face. */
function timePicture(
  face: Face,
  index: number,
  digits: readonly number[],
  alone: boolean
): RgbaImage | undefined {
  const shown = new Set(digits);
  const frame = render(face, { style: index, visible: (i) => !alone || shown.has(i) });
  const boxes = digits.flatMap((i) => frame.boxes[i] ?? []);
  if (boxes.length === 0) return undefined;
  const area = {
    x1: Math.max(0, Math.min(...boxes.map((b) => b.x1))),
    y1: Math.max(0, Math.min(...boxes.map((b) => b.y1))),
    x2: Math.min(frame.width - 1, Math.max(...boxes.map((b) => b.x2))),
    y2: Math.min(frame.height - 1, Math.max(...boxes.map((b) => b.y2))),
  };
  return cropped(frame.width, frame.rgba, area);
}

/** The swatch of digits too dark to show on black. */
const DARK = '#202020';

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** The average colour of the picture's lit pixels, as `#rrggbb`; `undefined` when it is all dark. */
function litColour({ data }: RgbaImage): string | undefined {
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lit = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
    if (lit < 64) continue;
    for (const c of [0, 1, 2]) sum[c]! += data[i + c]! * lit;
    weight += lit;
  }
  return weight === 0 ? undefined : `#${sum.map((s) => hex(s / weight)).join('')}`;
}

const catalogue = parseCatalogue(readFileSync(join(CORPUS, 'catalogue.json'), 'utf8')).toSorted(
  (a, b) => a.id.localeCompare(b.id)
);
const times = [];
for (const { id: padded, name } of catalogue) {
  const id = Number(padded);
  if (!existsSync(stockPath(id))) {
    console.warn(`${padded} is not in ${CORPUS}, skipped`);
    continue;
  }
  const face = parse(new Uint8Array(readFileSync(stockPath(id))));
  const thumb = preview(face)?.frames[0];
  if (thumb) writeFileSync(join(stock, 'previews', `${id}.png`), encodePng(decodeRaster(thumb)));
  const seen = new Set<string>();
  const kept = [];
  for (const [index, style] of styles(face).entries()) {
    const digits = timeDigits(style);
    const alone = digits && timePicture(face, index, digits, true);
    if (!digits || !alone) continue;
    const colour = litColour(alone);
    const picture = colour ? alone : timePicture(face, index, digits, false);
    if (!picture) continue;
    const hash = createHash('sha256').update(picture.data).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    writeFileSync(join(stock, 'time', `${id}-${index}.png`), encodePng(picture));
    kept.push({ style: index, colour: colour ?? DARK });
  }
  if (kept.length > 0) times.push({ id, name, styles: kept });
}
writeFileSync(join(stock, 'time.json'), `${JSON.stringify(times, null, 2)}\n`);
console.log(
  `${times.length} faces with a digit time, ${times.reduce((n, t) => n + t.styles.length, 0)} looks`
);
