// Writes the small files the studio shows stock faces with, so it need not fetch every .bin:
// - stock/previews/<id>.png: each face's store thumbnail (preview.bin, style 0)
// - stock/time.json: the faces whose time is four digit Sprites, with their styles that draw it
//   differently, as [{ id, name, styles: [{ style, colour }] }]
// - stock/time/<id>-<style>.png: that time at 10:08, cropped to the digits and their colon, on
//   black; dark digits, which black would hide, on the face's own background
// Pictures an earlier run wrote for faces or looks no longer offered are deleted.
// Usage: bun scripts/stock-thumbnails.ts [archive dir]   (default ../fit3-archive; needs corpus/stock)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DataSource,
  decodeRaster,
  isTimeSeparator,
  parse,
  preview,
  styles,
  TIME_DIGIT_SOURCES,
  WidgetType,
  type PanelBox,
  type RgbaImage,
  type StyleEntry,
} from '../packages/format/src/index.ts';
import { CORPUS, encodePng, stockPath } from '../packages/project/node/index.ts';
import { parseCatalogue } from '../packages/project/node/stock.ts';
import { render, type Area, type RenderResult } from '../packages/render/src/index.ts';

const archive = resolve(process.argv[2] ?? join(import.meta.dirname, '../../fit3-archive'));
const stock = join(archive, 'stock');
const PICTURE_FOLDERS = ['previews', 'time'];
for (const folder of PICTURE_FOLDERS) mkdirSync(join(stock, folder), { recursive: true });

const written = new Set<string>();

/** Writes picture `path` of the stock folder, and remembers it is still offered. */
function writePicture(path: string, picture: RgbaImage) {
  writeFileSync(join(stock, path), encodePng(picture));
  written.add(path);
}

/** Deletes the pictures a run before this one wrote for faces or looks no longer offered. */
function deleteStalePictures() {
  for (const folder of PICTURE_FOLDERS)
    for (const file of readdirSync(join(stock, folder)))
      if (file.endsWith('.png') && !written.has(`${folder}/${file}`))
        rmSync(join(stock, folder, file));
}

/** The indices of `style`'s four time digit Sprites, or `undefined` unless there is one of each. */
function timeDigits(style: StyleEntry): number[] | undefined {
  const found = TIME_DIGIT_SOURCES.map((source: number) =>
    style.widgets.flatMap((w, i) =>
      w.type === WidgetType.Sprite && w.source === source ? [i] : []
    )
  );
  return found.every((indices) => indices.length === 1) ? found.flat() : undefined;
}

const panelBox = ({ x1, y1, x2, y2 }: Area): PanelBox => ({
  x: x1,
  y: y1,
  width: x2 - x1 + 1,
  height: y2 - y1 + 1,
});

/** The indices of `style`'s still pictures between the hour and the minutes: the time's colon. */
function timeSeparators(style: StyleEntry, frame: RenderResult): number[] {
  const boxOf = (source: number) => {
    const index = style.widgets.findIndex(
      (w) => w.type === WidgetType.Sprite && w.source === source
    );
    const area = frame.boxes[index];
    return area ? panelBox(area) : undefined;
  };
  const hourUnits = boxOf(DataSource.HourUnits);
  const minuteTens = boxOf(DataSource.MinuteTens);
  if (!hourUnits || !minuteTens) return [];
  return style.widgets.flatMap((w, i) => {
    const area = frame.boxes[i];
    const between =
      w.type === WidgetType.Static &&
      w.source === 0 &&
      area &&
      isTimeSeparator(panelBox(area), hourUnits, minuteTens);
    return between ? [i] : [];
  });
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

/** Where `digits` are drawn in `frame`, kept on the panel; `undefined` when they draw nothing. */
function digitsArea(frame: RenderResult, digits: readonly number[]): Area | undefined {
  const boxes = digits.flatMap((i) => frame.boxes[i] ?? []);
  if (boxes.length === 0) return undefined;
  return {
    x1: Math.max(0, Math.min(...boxes.map((b) => b.x1))),
    y1: Math.max(0, Math.min(...boxes.map((b) => b.y1))),
    x2: Math.min(frame.width - 1, Math.max(...boxes.map((b) => b.x2))),
    y2: Math.min(frame.height - 1, Math.max(...boxes.map((b) => b.y2))),
  };
}

/** The swatch of digits too dark to show on black. */
const DARK = '#202020';

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** The brightest channel a pixel needs to count as part of the digits rather than the dark around them. */
const LIT = 64;

/** The average colour of the picture's lit pixels, as `#rrggbb`; `undefined` when it is all dark. */
function litColour({ data }: RgbaImage): string | undefined {
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lit = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
    if (lit < LIT) continue;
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
  if (thumb) writePicture(`previews/${id}.png`, decodeRaster(thumb));
  const seen = new Set<string>();
  const kept = [];
  for (const [index, style] of styles(face).entries()) {
    const digits = timeDigits(style);
    if (!digits) continue;
    const whole = render(face, { style: index });
    const time = [...digits, ...timeSeparators(style, whole)];
    const shown = new Set(time);
    const timeOnly = render(face, { style: index, visible: (i) => shown.has(i) });
    const area = digitsArea(timeOnly, time);
    if (!area) continue;
    const alone = cropped(timeOnly.width, timeOnly.rgba, area);
    const colour = litColour(alone);
    const picture = colour ? alone : cropped(whole.width, whole.rgba, area);
    const hash = createHash('sha256').update(picture.data).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    writePicture(`time/${id}-${index}.png`, picture);
    kept.push({ style: index, colour: colour ?? DARK });
  }
  if (kept.length > 0) times.push({ id, name, styles: kept });
}
deleteStalePictures();
writeFileSync(join(stock, 'time.json'), `${JSON.stringify(times, null, 2)}\n`);
console.log(
  `${times.length} faces with a digit time, ${times.reduce((n, t) => n + t.styles.length, 0)} looks`
);
