import {
  DataSource,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  parse,
  styles,
  TIME_DIGIT_SOURCES,
  type Face,
  type RgbaImage,
} from '@fit3/format';
import { decompile, fontFamily, MAX_FONT_BINDINGS, sourceId, type Element } from '@fit3/project';
import { loadProject as loadNode } from '@fit3/project/node';
import { compile, ROM_FONTS } from '@fit3/project';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test, vi } from 'vitest';

import { DOT_COLOURS, DOT_LOOKS, dotDigitStyle, dotLook, dotLookOf, LARGE } from '@/lib/dot-digits';
import { currentTrial, ready, type TrialOf } from '@/lib/gallery';
import { fetchStockTimes } from '@/lib/stock';
import { stockDigitStyle } from '@/lib/stock-digits';
import { tryStyle } from '@/lib/style-trial';
import { layerThumbnail } from '@/lib/thumbnails';
import {
  boundFonts,
  familyFonts,
  progressStyles,
  textFonts,
  textStyles,
  weekdayDictionary,
} from '@/lib/text-styles';
import {
  freeGroupName,
  isTimeDigits,
  styleAsGroup,
  WIDGETS,
  type WidgetStyle,
} from '@/lib/widget-style';

import { corpusFace, PHOSPHOR } from '../support';

const skeleton = corpusFace(69);

/** The fit3-archive's index of the stock faces' times, beside this repository. */
const ARCHIVE_TIMES = join(import.meta.dirname, '../../../../../fit3-archive/stock/time.json');

/** Stock faces whose time is four digit sprites, in the looks the gallery offers them in. */
const STOCK_TIMES = [
  { id: 120, name: 'Classic digital', style: 0 },
  { id: 13, name: 'Wish', style: 0 },
  { id: 13, name: 'Wish', style: 2 },
  { id: 39, name: 'Sand dune', style: 0 },
  { id: 43, name: 'Activity arc', style: 3 },
  { id: 47, name: 'Mirrored curves', style: 0 },
  { id: 66, name: 'Angled info', style: 0 },
  { id: 105, name: 'Fitness pro 2', style: 1 },
  { id: 111, name: 'Multiplex digital', style: 0 },
  { id: 114, name: 'Hanging ribbons', style: 0 },
];

const TIME_SOURCES = new Set<number>(TIME_DIGIT_SOURCES);

const isTimeDigit = (e: Element) =>
  e.kind === 'digit' && TIME_SOURCES.has(sourceId(e.source) ?? -1);

const placeAndFrames = (e: Element) => ({
  kind: e.kind,
  source: 'source' in e && e.source !== undefined ? sourceId(e.source) : undefined,
  x: 'x' in e ? e.x : undefined,
  y: 'y' in e ? e.y : undefined,
  frames: 'images' in e ? e.images.length : 0,
  format: 'format' in e ? e.format : undefined,
});

function newProject(bytes: Uint8Array) {
  const { project } = decompile(bytes, { skeleton: 69, faceId: 230, name: 'test' });
  const { preview: _rendered, ...withoutPreview } = project;
  return { project: withoutPreview, face: parse(bytes) };
}

/** A half see-through full-panel picture in too many colours for a palette, tinted by `shade`. */
const fullPanel = (shade: number): RgbaImage => {
  const data = new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * 4);
  for (let i = 0; i < PANEL_WIDTH * PANEL_HEIGHT; i++)
    data.set([i % PANEL_WIDTH, Math.floor(i / PANEL_WIDTH) % 256, shade * 40, 128], i * 4);
  return { width: PANEL_WIDTH, height: PANEL_HEIGHT, data };
};

function expectOnPanel(elements: readonly Element[], pictures: ReadonlyMap<string, RgbaImage>) {
  for (const element of elements) {
    if (element.kind !== 'digit') continue;
    const [first] = element.images;
    const picture = first === undefined ? undefined : pictures.get(first);
    expect(picture).toBeDefined();
    expect(element.x).toBeGreaterThanOrEqual(0);
    expect(element.y).toBeGreaterThanOrEqual(0);
    expect(element.x + (picture?.width ?? 0)).toBeLessThanOrEqual(PANEL_WIDTH);
    expect(element.y + (picture?.height ?? 0)).toBeLessThanOrEqual(PANEL_HEIGHT);
  }
}

describe('dot digits', () => {
  test('are the four time digits, sharing ten pictures, centred on the panel', () => {
    for (const look of DOT_LOOKS) {
      const style = dotDigitStyle(look);
      expect(style.elements.map((e) => (e.kind === 'digit' ? e.source : e.kind))).toEqual([
        DataSource.HourTens,
        DataSource.HourUnits,
        DataSource.MinuteTens,
        DataSource.MinuteUnits,
      ]);
      expect(style.elements.map((e) => ('images' in e ? e.images.length : 0))).toEqual([
        3, 10, 6, 10,
      ]);
      expect(style.pictures.size).toBe(10);
      expect(style.proof).toBe('watch');
      expectOnPanel(style.elements, style.pictures);
    }
  });

  test('light only the dots of the glyph, in the look’s colour', () => {
    const look = DOT_LOOKS[0];
    if (!look) throw new Error('no dot look');
    const one = [...dotDigitStyle(look).pictures.values()][1];
    if (!one) throw new Error('no picture of 1');
    const pixelAt = (x: number, y: number) => {
      const at = (y * one.width + x) * 4;
      return [...one.data.subarray(at, at + 4)];
    };
    const topOfTheStem = pixelAt(2 * look.cell, 0);
    expect(topOfTheStem).toEqual([...look.color, 255]);
    expect(pixelAt(0, 0)).toEqual([0, 0, 0, 0]);
  });
});

describe('stock digits', () => {
  test.skipIf(!skeleton)('takes the four time digits of a face, their pictures and layout', () => {
    if (!skeleton) return;
    const dots = dotDigitStyle({ name: 'Synthetic', cell: 6, block: 5, color: [255, 0, 0] });
    const { project, assets } = decompile(skeleton, { skeleton: 69 });
    const shiftedRight = dots.elements.map((e) => ('x' in e ? { ...e, x: e.x + 3 } : e));
    const withDotTime = {
      ...project,
      style: [...project.style.filter((e) => !isTimeDigit(e)), ...shiftedRight],
    };
    const picture = (path: string) => {
      const found = assets.get(path) ?? dots.pictures.get(path);
      if (!found) throw new Error(`no picture ${path}`);
      return found;
    };
    const { bytes } = compile(withDotTime, picture, skeleton, { optimize: false });

    const style = stockDigitStyle(bytes, 'Synthetic face');
    expect(style.elements.map(placeAndFrames)).toEqual(dots.elements.map(placeAndFrames));
    expect([...style.pictures.values()]).toEqual([...dots.pictures.values()]);
    expect(style.proof).toBe('watch');
  });

  test.skipIf(!skeleton)('refuses a face whose time is not one set of four digits', () => {
    const cli = loadNode(PHOSPHOR);
    const twoClocks = compile(cli.project, cli.assets, cli.skeleton).bytes;
    expect(() => stockDigitStyle(twoClocks, 'PHOSPHOR')).toThrow(
      'PHOSPHOR has no four time digits to take'
    );
  });

  test.skipIf(!corpusFace(13))(
    'takes the digits of the style asked for, in the same places',
    () => {
      const bytes = corpusFace(13);
      if (!bytes) return;
      const blue = stockDigitStyle(bytes, 'Wish');
      const amber = stockDigitStyle(bytes, 'Wish', 2);
      expect(amber.elements.map(placeAndFrames)).toEqual(blue.elements.map(placeAndFrames));
      expect([...amber.pictures.values()]).not.toEqual([...blue.pictures.values()]);
    }
  );

  test.skipIf(!corpusFace(13))('takes the colon between the hour and the minutes', () => {
    const bytes = corpusFace(13);
    if (!bytes) return;
    const { elements } = stockDigitStyle(bytes, 'Wish');
    const separator = elements.find((element) => element.id === 'separator');
    const xOf = (id: string) => {
      const element = elements.find((e) => e.id === id);
      return element && 'x' in element ? element.x : Number.NaN;
    };
    expect(separator?.kind).toBe('image');
    expect(xOf('separator')).toBeGreaterThan(xOf('hour units'));
    expect(xOf('separator')).toBeLessThan(xOf('minute tens'));
    expect(isTimeDigits(elements)).toBe(true);
  });

  for (const { id, name, style: look } of STOCK_TIMES)
    test.skipIf(!skeleton || !corpusFace(id))(
      `${name} (${id}, style ${look}) fits a new project`,
      () => {
        const bytes = corpusFace(id);
        if (!bytes || !skeleton) return;
        const style = stockDigitStyle(bytes, name, look);
        expectOnPanel(style.elements, style.pictures);
        const trial = tryStyle(newProject(skeleton), style);
        expect(trial.ok ? [] : trial.problems).toEqual([]);
      }
    );
});

test.skipIf(!skeleton || !existsSync(ARCHIVE_TIMES))(
  "every look of the archive's stock time index fits a new project",
  async () => {
    if (!skeleton) return;
    vi.stubGlobal('fetch', async () => new Response(readFileSync(ARCHIVE_TIMES)));
    const times = await fetchStockTimes();
    vi.unstubAllGlobals();
    const misfits = times.flatMap(({ id, name, looks }) => {
      const bytes = corpusFace(id);
      if (!bytes) return [`${id}: not in the corpus`];
      return looks.flatMap(({ style: look }) => {
        const trial = tryStyle(newProject(skeleton), stockDigitStyle(bytes, name, look));
        return trial.ok ? [] : [`${id}-${look}: ${trial.problems.join('; ')}`];
      });
    });
    expect(misfits).toEqual([]);
  }
);

const coloursOf = (offered: readonly WidgetStyle[]) =>
  new Set(offered.flatMap((s) => s.elements.map((e) => ('color' in e ? e.color : undefined))));

const notes = (face: Face) => textStyles(face, 'steps').flatMap((s) => s.note ?? []);

const ALPHA = 3;
const isLitChannel = (value: number, index: number) => index % 4 !== ALPHA && value > 0;

describe('text and progress styles', () => {
  test.skipIf(!skeleton)('use the fonts and the weekday names stock 69 binds', () => {
    if (!skeleton) return;
    const face = parse(skeleton);
    expect(boundFonts(face).map((f) => f.label)).toEqual([
      'MiSans 24',
      'MiSans 40',
      'Roboto Medium 16',
    ]);
    const fonts = textFonts(face).map((f) => f.label);
    expect(fonts).toHaveLength(ROM_FONTS.length);
    expect(fonts.slice(0, 3)).toEqual(['MiSans 10', 'MiSans 12', 'MiSans 16']);
    expect(fonts).toContain('Roboto Medium 16');
    expect(fonts).toContain('Roboto Bold Italic 24');
    expect(weekdayDictionary(face)).toBe(0);
    const weekday = textStyles(face, 'weekday');
    expect(weekday.map((s) => s.name)).toEqual(familyFonts(face).map((f) => f.label));
    expect(weekday[0]?.elements[0]).toMatchObject({
      kind: 'text',
      source: 'Weekday',
      dictionary: 0,
      font: { selector: 0, size: 24 },
      align: 'center',
    });
    expect(weekday.every((s) => s.proof === 'emulator')).toBe(true);
    expect(textStyles(face, 'time')).toEqual([]);
  });

  test.skipIf(!skeleton)('offer one font of each family, a bound size first', () => {
    if (!skeleton) return;
    const labels = familyFonts(parse(skeleton)).map((f) => f.label);
    expect(labels).toEqual([
      'MiSans 24',
      'Roboto 40',
      'Roboto Black 44',
      'Roboto Bold 30',
      'Roboto Bold Italic 24',
      'Roboto Condensed 24',
      'Roboto Italic 24',
      'Roboto Medium 16',
      'Roboto Thin 40',
      'Serif Bold 34',
    ]);
  });

  test.skipIf(!skeleton)(
    'draw text and progress lines in the colour asked for, white unasked',
    () => {
      if (!skeleton) return;
      const face = parse(skeleton);
      expect(coloursOf([...textStyles(face, 'steps'), ...progressStyles('steps')])).toEqual(
        new Set(['#ffffff'])
      );
      expect(
        coloursOf([...textStyles(face, 'steps', '#ffb000'), ...progressStyles('steps', '#ffb000')])
      ).toEqual(new Set(['#ffb000']));
      expect(progressStyles('steps')).toHaveLength(1);
    }
  );

  test.skipIf(!skeleton)('compile onto a new project', () => {
    if (!skeleton) return;
    const revision = newProject(skeleton);
    const { face } = revision;
    const kept = styles(face)[0]?.widgets.length ?? 0;
    for (const widget of WIDGETS)
      for (const style of [...progressStyles(widget), ...textStyles(face, widget)]) {
        const trial = tryStyle(revision, style);
        const drawn = trial.ok ? styles(trial.face)[0]?.widgets.length : trial.problems;
        expect([trial.ok && trial.added, drawn]).toEqual([[kept], kept + 1]);
        const preview = trial.ok ? layerThumbnail(trial.face, false, undefined, trial.added) : null;
        expect(preview?.rgba.some(isLitChannel)).toBe(true);
      }
  });

  test.skipIf(!skeleton)(
    'note the fonts a face has yet to bind, and offer only bound ones once it binds five',
    () => {
      if (!skeleton) return;
      const { project, face } = newProject(skeleton);
      const withNewFont = (on: Face) => {
        const style = textStyles(on, 'steps').find((s) => s.note !== undefined);
        const trial = style ? tryStyle({ project, face: on }, style) : undefined;
        if (!trial?.ok) throw new Error('no text in a new font compiles');
        return trial.face;
      };
      expect(new Set(notes(face))).toEqual(new Set(['Uses 1 of 2 free fonts']));
      const fourFonts = withNewFont(face);
      expect(new Set(notes(fourFonts))).toEqual(new Set(['Uses the last free font']));
      const full = withNewFont(fourFonts);
      expect(boundFonts(full)).toHaveLength(MAX_FONT_BINDINGS);
      expect(notes(full)).toEqual([]);
      const boundFamilies = new Set(boundFonts(full).map((f) => fontFamily(f.font.selector)));
      expect(new Set(familyFonts(full).map((f) => fontFamily(f.font.selector)))).toEqual(
        boundFamilies
      );
    }
  );

  test('offer a progress line only for the battery and the steps', () => {
    expect(progressStyles('battery')[0]?.elements[0]).toMatchObject({
      kind: 'rule',
      source: 'Battery',
    });
    expect(progressStyles('steps')[0]?.proof).toBe('watch');
    expect(progressStyles('calories')).toEqual([]);
  });
});

describe('tryStyle', () => {
  test.skipIf(!skeleton)('says why a style would break the picture memory limit', () => {
    if (!skeleton) return;
    const files = ['a.png', 'b.png', 'c.png'];
    const heavy: WidgetStyle = {
      name: 'heavy',
      proof: 'watch',
      elements: files.map((image): Element => ({
        kind: 'image',
        id: image,
        x: 0,
        y: 0,
        image,
        format: 'rgb565a',
      })),
      pictures: new Map(files.map((file, i) => [file, fullPanel(i + 1)])),
    };
    const trial = tryStyle(newProject(skeleton), heavy);
    expect(trial.ok).toBe(false);
    expect(trial.ok ? '' : trial.problems.join('\n')).toMatch(/memory/i);
  });

  test.skipIf(!skeleton)('records the revision it was made on', () => {
    if (!skeleton) return;
    const revision = newProject(skeleton);
    const [style] = progressStyles('battery');
    if (!style) throw new Error('no battery line');
    expect(tryStyle(revision, style)).toMatchObject({ ok: true, base: revision });
  });

  test.skipIf(!skeleton)('waits for a face that has not caught up with the project', () => {
    if (!skeleton) return;
    const [style] = progressStyles('battery');
    if (!style) throw new Error('no battery line');
    const trial = tryStyle({ ...newProject(skeleton), faceBehind: true }, style);
    expect(trial).toEqual({ ok: false, problems: [expect.stringMatching(/catching up/)] });
  });
});

describe('currentTrial', () => {
  test.skipIf(!skeleton)('never hands over a trial of another entry or project', () => {
    if (!skeleton) return;
    const { project } = newProject(skeleton);
    const [white] = progressStyles('battery');
    const [amber] = progressStyles('battery', '#ffb000');
    if (!white || !amber) throw new Error('no battery line');
    const whiteEntry = ready(white);
    const amberEntry = ready(amber);
    const whiteTrial: TrialOf = {
      entry: whiteEntry,
      from: project,
      tried: { ok: false, problems: [] },
    };
    expect(currentTrial(whiteTrial, whiteEntry, project)).toBe(whiteTrial);
    expect(currentTrial(whiteTrial, amberEntry, project)).toBeUndefined();
    expect(currentTrial(whiteTrial, whiteEntry, { ...project })).toBeUndefined();
    expect(currentTrial(undefined, whiteEntry, project)).toBeUndefined();
  });
});

describe('styleAsGroup', () => {
  const style = dotDigitStyle(DOT_LOOKS[0] ?? { name: 'x', cell: 1, block: 1, color: [0, 0, 0] });

  test('names the group after the widget, or the next free number', () => {
    const elements: Element[] = [{ kind: 'keep', id: 'a', reuse: 0, type: 'Arc', group: 'time' }];
    expect(freeGroupName([], 'time')).toBe('time');
    expect(freeGroupName(elements, 'time')).toBe('time 2');
    expect(freeGroupName(elements, 'heart rate')).toBe('heart rate');
  });

  test('puts every element in the group, with ids of their own and the folder’s file names', () => {
    const existing: Element[] = [{ kind: 'keep', id: 'time hour tens', reuse: 0, type: 'Arc' }];
    const [first] = style.pictures.keys();
    const added = styleAsGroup(style, existing, 'time', (path) =>
      path === first ? 'renamed.png' : path
    );
    expect(added.map((e) => e.group)).toEqual(['time', 'time', 'time', 'time']);
    expect(added.map((e) => e.id)).toEqual([
      'time hour tens-2',
      'time hour units',
      'time minute tens',
      'time minute units',
    ]);
    expect(added[0]?.kind === 'digit' && added[0].images[0]).toBe('renamed.png');
  });
});

describe('dotLookOf', () => {
  test('reads the size and colour back from every dot font picture', () => {
    for (const colour of DOT_COLOURS) {
      for (const file of dotDigitStyle(dotLook(LARGE, colour)).pictures.keys()) {
        expect(dotLookOf(`assets/${file}`)).toEqual({ size: LARGE, colour });
      }
    }
  });

  test('knows nothing of other pictures', () => {
    expect(dotLookOf('assets/hour-0.png')).toBeUndefined();
  });
});
