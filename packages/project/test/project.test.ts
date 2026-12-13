import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync, crc32 as zlibCrc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import {
  aod,
  decodeRaster,
  widgetImages,
  encodeRaster,
  fontBindings,
  ImageFormat,
  keepStyles,
  parse,
  serialize,
  setFaceId,
  styles,
  validate,
  pictureMemory,
  WidgetType,
  type RgbaImage,
} from '../../format/src/index.ts';
import { asFontPack, render } from '../../render/src/index.ts';
import { decodePng, encodePng, loadProject, stockPath } from '../node/index.ts';
import { isStoreUrl, storeHash } from '../node/stock.ts';
import {
  compile,
  CompileError,
  crc32,
  decompile,
  validateProject,
  type Align,
  type Element,
  type ImageElement,
  type Project,
  type TextElement,
  ROM_FONTS,
} from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const PROJECTS = join(ROOT, 'projects');
const FONT_PACK = join(ROOT, 'packages/render/data/fontpack.json');
/** sha256 of the files shipped to the watch (design/dl/PHOSPHOR-{bitmap,linhas}.bin, 2026-12-09). */
const SHIPPED = {
  'phosphor-status': 'ae868bab5c248aec4b435bbb5991436ed9b159a814535d8c37fae7ddda9a466d',
  'phosphor-linhas': '5a904795fe8f51c2470932cb0cf3463946a229a10ad2d76009835841995b9b47',
};
/** sha256 of the .bin each ported project reproduces (design/dl zips; cmd* from the old faces/phosphor --cmdline). */
const PORTED = {
  'phosphor-v3-a': 'ba60c866c4ac933e06377b6d3539761b61985a8b5cb92d793bdd2dfa59e7c23f',
  'phosphor-v3-b': '2dac85df662bef582e0fc7fba553a07295a5916017ad8635f461a880094ea4b5',
  'phosphor-v3-c': '89d818345025d9493c6d30692836915ffb7257a20b57e1bbc18d82cde6861f37',
  'phosphor-bloco-1': '2819a514d2fc981f0a1a3d64a1018f20c64153b9ef29104a37b06bed522728eb',
  'phosphor-bloco-2': 'ae0967de48f840e36eb03597c8c8cb00ff16023c14318196258528c4a95b7a5e',
  'phosphor-bloco-3': 'd0cea650bb1956bcec21ba64acfbc2600f9690e50779e44cf38da71fcad67eea',
  'phosphor-bloco-4': 'dd463959287dbda656b6626a3d062cd4f96c331496f54dd6a0bd449a21f96204',
  'phosphor-bloco-5': 'df72662d25022bc6724384b7731648aa59d864b3e01a01ff2d209219b821ac96',
  'phosphor-cmd1': '793b4aac31670cb112ca7422eafaaf60cbdcfc029917d83b9c7fff255c9f51b9',
  'phosphor-cmd2': '2356cf4f8e5ef306d938c9e3076f118227bd1f69238f43b5f70402141c741590',
  'phosphor-cmd3': 'dcf6306e2de90e808455463439b1d929405d3fa8e0f5f8b796a37997ba62e2f5',
  'phosphor-cmd4': '1264a3ead71d9a17e105e300e76602377f0dda5b60eb12a53e1076ebc2411d56',
  'phosphor-cmd6': 'bdfae3c9e2a2b866f85767d9cbb795acbef889f7faf9de9ffb6d5c6455482c9b',
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const clone = (p: Project): Project => structuredClone(p);
const tmp = mkdtempSync(join(tmpdir(), 'fit3-project-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const status = loadProject(join(PROJECTS, 'phosphor-status'));
const linhas = loadProject(join(PROJECTS, 'phosphor-linhas'));

describe('face.json schema', () => {
  it('accepts the PHOSPHOR projects', () => {
    expect(validateProject(status.project)).toEqual([]);
    expect(validateProject(linhas.project)).toEqual([]);
  });

  const broken: [string, (p: Project) => void, string][] = [
    ['a stock face id', (p) => (p.faceId = 69), '$.faceId'],
    ['a duplicate id', (p) => (p.style[1]!.id = p.style[0]!.id), '$.style[1].id'],
    [
      'an unknown source name',
      (p) => Object.assign(p.style[1]!, { source: 'Pulse' }),
      '$.style[1].source',
    ],
    [
      'reuse out of skeleton order',
      (p) => Object.assign(p.style[2]!, { reuse: 0 }),
      '$.style[2].reuse',
    ],
    [
      'reuse after an appended element',
      (p) => p.style.push({ ...p.style[0]!, id: 'late' }),
      '$.style[23].reuse',
    ],
    ['an empty group name', (p) => Object.assign(p.style[1]!, { group: '' }), '$.style[1].group'],
    [
      'a group split by another element',
      (p) => {
        Object.assign(p.style[1]!, { group: 'time' });
        Object.assign(p.style[3]!, { group: 'time' });
      },
      '$.style[3].group',
    ],
    [
      'originals that are not one per picture',
      (p) => Object.assign(p.style[1]!, { originals: ['time/0.png'] }),
      '$.style[1].originals',
    ],
    ['an AOD element that does not reuse', (p) => delete p.aod[0]!.reuse, '$.aod[0].reuse'],
    ['a bad colour', (p) => Object.assign(p.style[5]!, { color: 'green' }), '$.style[5].color'],
    [
      'eleven digit images',
      (p) => Object.assign(p.style[2]!, { images: Array(11).fill('x.png') }),
      '$.style[2].images',
    ],
    [
      'a second Animation',
      (p) => p.style.push({ ...p.style.at(-1)!, id: 'donut2' }),
      '$.style[23]',
    ],
    [
      'a flat Rule crossing the top edge (boot loop)',
      (p) =>
        p.style.push({
          kind: 'rule',
          id: 'r',
          source: 'Steps',
          x: 0,
          y: 0,
          x2: 100,
          y2: 0,
          thickness: 4,
          color: '#fff',
          rounded: false,
        }),
      '$.style[23].y',
    ],
    [
      'a diagonal Rule whose end crosses the bottom edge',
      (p) =>
        p.style.push({
          kind: 'rule',
          id: 'r',
          source: 'Steps',
          x: 0,
          y: 300,
          x2: 100,
          y2: 401,
          thickness: 4,
          color: '#fff',
          rounded: false,
        }),
      '$.style[23].y',
    ],
  ];
  it.each(broken)('rejects %s', (_, edit, path) => {
    const p = clone(status.project);
    edit(p);
    expect(validateProject(p).map((i) => i.path)).toContain(path);
  });

  it('rejects a non-object and a wrong version', () => {
    expect(validateProject([])).toHaveLength(1);
    expect(validateProject({ ...status.project, version: 2 }).map((i) => i.path)).toContain(
      '$.version'
    );
  });
});

describe('compile', () => {
  it.each([
    ['phosphor-status', status],
    ['phosphor-linhas', linhas],
  ] as const)('%s compiles to the shipped bytes, validates and parses back', (name, p) => {
    const { bytes, warnings } = compile(p.project, p.assets, p.skeleton, { optimize: false });
    expect(sha(bytes)).toBe(SHIPPED[name]);
    expect(warnings).toEqual([]);
    expect(validate(bytes).filter((i) => i.severity === 'error')).toEqual([]);
    const face = parse(bytes);
    expect(same(serialize(face), bytes)).toBe(true);
    expect(styles(face)).toHaveLength(1);
    expect(styles(face)[0]!.widgets).toHaveLength(p.project.style.length);
    expect(aod(face)!.widgets).toHaveLength(4);
  });

  it.each(Object.entries(PORTED))('%s compiles to its reference bytes', (name, hash) => {
    const p = loadProject(join(PROJECTS, name));
    expect(sha(compile(p.project, p.assets, p.skeleton, { optimize: false }).bytes)).toBe(hash);
  });

  const refuses: [string, (p: Project) => void, RegExp][] = [
    [
      'a reused Sprite with another image count',
      (p) =>
        Object.assign(p.style[1]!, {
          images: p.style[2]!.kind === 'digit' ? p.style[2]!.images : [],
        }),
      /keeps its image count/,
    ],
    [
      'reusing a Pair as an image',
      (p) => Object.assign(p.style[5]!, { kind: 'image', image: 'bg.png' }),
      /is Pair, not a image/,
    ],
    ['dropping an AOD widget', (p) => p.aod.pop(), /every skeleton AOD widget/],
    [
      'a font size the skeleton does not bind',
      (p) => Object.assign(p.style[5]!, { font: { selector: 3, size: 20 } }),
      /binds no font selector 3 size 20/,
    ],
    ['a missing asset', (p) => Object.assign(p.style[0]!, { image: 'nope.png' }), /nope\.png/],
  ];
  it.each(refuses)('refuses %s', (_, edit, message) => {
    const p = clone(status.project);
    edit(p);
    expect(() => compile(p, status.assets, status.skeleton)).toThrow(message);
  });

  it('binds ROM fonts the skeleton lacks, loaded by every style, and round-trips', () => {
    const p = clone(status.project);
    Object.assign(p.style[5]!, { font: { selector: 0, size: 32 } });
    Object.assign(p.style[6]!, { font: { selector: 9, size: 24 } });
    const { bytes } = compile(p, status.assets, status.skeleton);
    const face = parse(bytes);
    expect([...fontBindings(face).values()].map((b) => `${b.selector}/${b.pixelSize}`)).toEqual([
      '0/24',
      '0/40',
      '3/16',
      '0/32',
      '9/24',
    ]);
    expect([styles(face)[0]!.fontCount, aod(face)!.fontCount]).toEqual([5, 5]);
    expect(validate(bytes).filter((i) => i.severity === 'error')).toEqual([]);
    const back = roundTrip(bytes);
    expect(back.same).toBe(true);
    expect(back.project.style[5]).toMatchObject({ font: { selector: 0, size: 32 } });
    expect(back.project.style[6]).toMatchObject({ font: { selector: 9, size: 24 } });
  });

  it.skipIf(!existsSync(FONT_PACK))('offers only ROM fonts with a font of their own', () => {
    const { map } = asFontPack(JSON.parse(readFileSync(FONT_PACK, 'utf8')));
    const keys = ROM_FONTS.map(({ selector, size }) => `${selector}/${size}`);
    const fontless = keys.filter((key) => (map[key] ?? -1) < 0);
    expect(fontless).toEqual([]);
    expect(new Set(keys.map((key) => map[key])).size).toBe(keys.length);
  });

  it('refuses text in more fonts than a stock face binds', () => {
    const p = clone(status.project);
    Object.assign(p.style[5]!, { font: { selector: 0, size: 10 } });
    Object.assign(p.style[6]!, { font: { selector: 0, size: 12 } });
    const hr = p.style[6]!;
    if (hr.kind !== 'text') throw new Error('not a text element');
    const { reuse: _reused, ...appended } = hr;
    p.style.push({ ...appended, id: 'more', font: { selector: 0, size: 18 } });
    expect(() => compile(p, status.assets, status.skeleton)).toThrow(/at most 5/);
  });

  it('ignores layer groups: a grouped project compiles to the same bytes', () => {
    const grouped = clone(status.project);
    for (const element of grouped.style.slice(1, 5)) element.group = 'time';
    expect(validateProject(grouped)).toEqual([]);
    const plain = compile(status.project, status.assets, status.skeleton).bytes;
    expect(same(compile(grouped, status.assets, status.skeleton).bytes, plain)).toBe(true);
  });

  it('ignores the originals of resized pictures', () => {
    const resized = clone(status.project);
    Object.assign(resized.style[0]!, { originals: ['originals/bg.png'] });
    expect(validateProject(resized)).toEqual([]);
    const plain = compile(status.project, status.assets, status.skeleton).bytes;
    expect(same(compile(resized, status.assets, status.skeleton).bytes, plain)).toBe(true);
  });

  it('refuses a thumbnail when the skeleton has no preview.bin', () => {
    const face = parse(status.skeleton);
    face.entries = face.entries.filter((e) => e.kind !== 'preview');
    expect(() => compile(status.project, status.assets, serialize(face))).toThrow(
      /skeleton has no preview\.bin/
    );
  });

  it('throws CompileError with every schema problem', () => {
    const p = clone(status.project);
    p.faceId = 1;
    p.name = '';
    const thrown = (() => {
      try {
        compile(p, status.assets, status.skeleton);
      } catch (err) {
        return err;
      }
      return undefined;
    })();
    expect(thrown).toBeInstanceOf(CompileError);
    expect(thrown).toHaveProperty('problems', [
      '$.name: must be a non-empty string',
      '$.faceId: must be an integer in 201–250 (custom range, §11)',
    ]);
  });
});

/** compile(decompile(x)) must equal x reduced to one style and renumbered. */
function roundTrip(bytes: Uint8Array) {
  const { project, assets } = decompile(bytes, { skeleton: 'skeleton.bin' });
  const out = compile(project, (path) => assets.get(path)!, bytes);
  const ref = parse(bytes);
  keepStyles(ref, 1);
  setFaceId(ref, project.faceId);
  return { project, same: same(out.bytes, serialize(ref)) };
}

describe('decompile → compile', () => {
  it.each([
    ['phosphor-status', status],
    ['phosphor-linhas', linhas],
  ] as const)('%s round-trips byte-identically', (_, p) => {
    const bytes = compile(p.project, p.assets, p.skeleton).bytes;
    const r = roundTrip(bytes);
    expect(r.same).toBe(true);
    expect(r.project.faceId).toBe(p.project.faceId);
    expect(r.project.style.map((e) => e.kind)).toEqual(p.project.style.map((e) => e.kind));
  });

  const sample = [1, 3, 13, 46, 69, 96, 106, 107].filter((id) => existsSync(stockPath(id)));
  it('has stock faces to sample (run `bun run fetch-stock`)', () => {
    expect(sample.length).toBeGreaterThan(0);
  });
  it.each(sample)('stock %i round-trips byte-identically', (id) => {
    const r = roundTrip(new Uint8Array(readFileSync(stockPath(id))));
    expect(r.same).toBe(true);
    expect(validateProject(r.project)).toEqual([]);
  });
});

const timeGroup = (elements: Project['style']) =>
  elements.flatMap((e, i) => (e.group === 'time' ? [i] : []));

describe.skipIf(!existsSync(stockPath(69)))('decompile', () => {
  it('groups the hour and minute digits that sit together as time', () => {
    const { project } = decompile(new Uint8Array(readFileSync(stockPath(69))), { skeleton: 69 });
    expect(timeGroup(project.style)).toEqual([1, 2, 3, 4]);
    expect(timeGroup(project.aod)).toEqual([0, 1, 2, 3]);
    expect(
      project.style.filter((e) => e.group === 'time').map((e) => 'source' in e && e.source)
    ).toEqual(['HourTens', 'HourUnits', 'MinuteTens', 'MinuteUnits']);
  });
});

describe.skipIf(!existsSync(stockPath(69)))('turned text', () => {
  const stock = new Uint8Array(readFileSync(stockPath(69)));
  const { project, assets } = decompile(stock, { skeleton: 69 });
  const withSteps = (edit: Partial<TextElement>) => {
    const p = clone(project);
    p.style.push({
      kind: 'text',
      id: 'steps',
      source: 'Steps',
      x: 10,
      y: 200,
      width: 120,
      height: 40,
      font: { selector: 0, size: 24 },
      color: '#ffffff',
      align: 'left',
      numberFormat: 0,
      rotation: 30,
      ...edit,
    });
    return compile(p, (path) => assets.get(path)!, stock).bytes;
  };

  it('compiles to a Comp the firmware turns, reading digits from the "0123456789" item', () => {
    const widget = styles(parse(withSteps({ align: 'center' })))[0]!.widgets.at(-1)!;
    if (widget.type !== WidgetType.Comp) throw new Error('not a Comp');
    expect([widget.x, widget.y, widget.width, widget.rotation]).toEqual([10, 200, 120, 300]);
    expect(widget.parts[0]).toMatchObject({ base: 7, numeric: 1 });
  });

  it('decompiles back to the same turned text', () => {
    const back = decompile(withSteps({ rotation: -45, align: 'right' }), { skeleton: 69 });
    expect(back.project.style.at(-1)).toMatchObject({
      kind: 'text',
      source: 'Steps',
      x: 10,
      align: 'right',
      rotation: 315,
    });
  });

  it('turns a reused text in place, keeping its draw order', () => {
    const p = clone(project);
    Object.assign(
      p.style.find((e) => e.id === 'w10-pair-Steps')!,
      { rotation: 90 }
    );
    const widgets = styles(parse(compile(p, (path) => assets.get(path)!, stock).bytes))[0]!.widgets;
    expect(widgets.map((w) => WidgetType[w.type])).toEqual(
      styles(parse(stock))[0]!.widgets.map((w, i) => (i === 10 ? 'Comp' : WidgetType[w.type]))
    );
    expect(widgets[10]).toMatchObject({ rotation: 900, globalIndex: 10 });
  });
});

/** `n` full-panel pictures, each under a different digit so that none of them is flattened. */
const fullPanel = (p: Project, n: number) => {
  for (let i = 0; i < n; i++)
    p.style.splice(-1 - 2 * i, 0, { kind: 'image', id: `big${i}`, x: 0, y: 0, image: 'bg.png' });
};

/** A `width` × `height` picture from (`left`, `top`) of one whose every pixel tells its place. */
const gradient = (width: number, height: number, left = 0, top = 0) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set(
        [(left + x) % 256, (top + y) % 256, (left + x + top + y) % 256, 255],
        (y * width + x) * 4
      );
  return { width, height, data };
};

/** PHOSPHOR status with `photo.png` appended on top at (`x`, `y`). */
const withPhoto = (x: number, y: number, align?: Align) => {
  const p = clone(status.project);
  p.style.push({ kind: 'image', id: 'photo', x, y, image: 'photo.png', format: 'rgb565', align });
  return p;
};

/** The top widget of the style in `bytes`, a Static, and its picture. */
const lastWidget = (bytes: Uint8Array) => {
  const style = styles(parse(bytes))[0]!;
  const widget = style.widgets.at(-1)!;
  if (widget.type !== WidgetType.Static) throw new Error('not a Static');
  return { widget, raster: decodeRaster(style.images[widget.image]!) };
};

describe('turned pictures', () => {
  const photo = gradient(41, 20);
  const assets = (path: string) => (path === 'photo.png' ? photo : status.assets(path));
  const turned = (rotation: number) => {
    const p = withPhoto(-30, 380);
    Object.assign(p.style.at(-1)!, { rotation });
    return compile(p, assets, status.skeleton).bytes;
  };

  it('compile to a battery Hand held at the angle about the whole picture, uncut', () => {
    const style = styles(parse(turned(-90)))[0]!;
    const widget = style.widgets.at(-1)!;
    if (widget.type !== WidgetType.Hand) throw new Error('not a Hand');
    expect(widget).toMatchObject({ x: -30, y: 380, source: 37, pivotX: 20, pivotY: 10 });
    expect([widget.startAngle, widget.endAngle]).toEqual([270, 270]);
    expect(decodeRaster(style.images[widget.image]!).width).toBe(41);
  });

  it('decompile back to the same turned picture', () => {
    const back = decompile(turned(30), { skeleton: 'skeleton.bin' });
    expect(back.project.style.at(-1)).toMatchObject({ kind: 'image', x: -30, rotation: 30 });
  });

  it('turn a reused picture in place, keeping its picture', () => {
    const p = clone(status.project);
    Object.assign(p.style[0]!, { rotation: 45 });
    const before = styles(parse(status.skeleton))[0]!.widgets[0]!;
    const widget = styles(parse(compile(p, status.assets, status.skeleton).bytes))[0]!.widgets[0]!;
    expect(widget).toMatchObject({ type: WidgetType.Hand, startAngle: 45, globalIndex: 0 });
    expect(widgetImages(widget)).toEqual(widgetImages(before));
  });

  it('refuse a turned palette, which the firmware draws as nothing', () => {
    const p = withPhoto(0, 0);
    Object.assign(p.style.at(-1)!, { rotation: 10, format: 'indexed8' });
    expect(() => compile(p, assets, status.skeleton)).toThrow(/cannot be indexed8/);
  });

  it('refuse a source on a turned picture', () => {
    const p = withPhoto(0, 0);
    Object.assign(p.style.at(-1)!, { rotation: 10, source: 'Steps' });
    expect(() => compile(p, assets, status.skeleton)).toThrow(/takes no source/);
  });
});

describe('pictures past the panel', () => {
  const photo = gradient(1000, 1500);
  const assets = (path: string) => (path === 'photo.png' ? photo : status.assets(path));

  it('compile a picture bigger than the panel, cut to the part it shows, at its corner', () => {
    const { bytes } = compile(withPhoto(-300, -500), assets, status.skeleton);
    const { widget, raster } = lastWidget(bytes);
    expect([widget.x, widget.y, raster.width, raster.height]).toEqual([0, 0, 256, 402]);
    const shown = decodeRaster(encodeRaster(gradient(256, 402, 300, 500), ImageFormat.RGB565));
    expect(raster.data).toEqual(shown.data);
  });

  it('count the cut picture in the memory budget, so a zoomed photo fits', () => {
    const r = compile(withPhoto(-300, -500), assets, status.skeleton);
    expect(r.warnings.join()).not.toMatch(/picture_memory/);
  });

  it('keep the whole picture in the uncut face an editor draws', () => {
    const { face } = compile(withPhoto(-300, -500), assets, status.skeleton, { uncut: true });
    const widget = styles(face)[0]!.widgets.at(-1)!;
    expect('x' in widget && [widget.x, widget.y]).toEqual([-300, -500]);
  });

  it('cut every frame of a Sprite by the same rows and columns', () => {
    const p = clone(status.project);
    const weekday = p.style.find((e) => e.id === 'weekday')!;
    Object.assign(weekday, { x: -5, y: 400 });
    const { bytes } = compile(p, status.assets, status.skeleton, { optimize: false });
    const style = styles(parse(bytes))[0]!;
    const sprite = style.widgets[p.style.indexOf(weekday)]!;
    if (sprite.type !== WidgetType.Sprite) throw new Error('not a Sprite');
    expect([sprite.x, sprite.y]).toEqual([0, 400]);
    const original = status.assets('weekday/0.png');
    expect(sprite.frames.map((f) => [style.images[f]!.width, style.images[f]!.height])).toEqual(
      sprite.frames.map(() => [original.width - 5, 2])
    );
  });

  it('warn about a picture wholly off the panel and keep one pixel of it there', () => {
    const r = compile(withPhoto(300, 0), assets, status.skeleton);
    expect(r.warnings.join()).toMatch(/style\.photo: lies wholly off the panel/);
    const { widget, raster } = lastWidget(r.bytes);
    expect([widget.x, widget.y, raster.width, raster.height]).toEqual([300, 0, 1, 1]);
  });

  it('refuse to cut a centred picture, whose place hangs on its width', () => {
    expect(() => compile(withPhoto(-300, 0, 'center'), assets, status.skeleton)).toThrow(
      /centred or right-aligned picture must fit inside the panel/
    );
  });
});

/** A `width` × `height` picture of one colour and one alpha. */
const flat = (width: number, height: number, rgba: readonly number[]): RgbaImage => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
};

const picture = (id: string, image: string, x: number, y: number): ImageElement => ({
  kind: 'image',
  id,
  image,
  x,
  y,
});
const styleOf = (bytes: Uint8Array) => styles(parse(bytes))[0]!;
const seeThrough = (id: string, image: string, x: number, y: number): ImageElement => ({
  ...picture(id, image, x, y),
  format: 'rgb565a',
});
const stills = (bytes: Uint8Array) =>
  styleOf(bytes).widgets.filter((w) => w.type === WidgetType.Static);

/** The background, three photos and a see-through picture over them, the time, and a tint on top. */
const stacked = () => {
  const p = clone(status.project);
  const digits = p.style.flatMap(({ reuse, ...e }) =>
    e.kind === 'digit' && reuse !== undefined ? [e] : []
  );
  p.style = [
    p.style[0]!,
    picture('a', 'photo-a.png', 0, 0),
    picture('b', 'photo-b.png', -44, 0),
    picture('c', 'photo-c.png', 0, 0),
    seeThrough('glass', 'glass.png', 100, 300),
    ...digits,
    seeThrough('tint', 'tint.png', 10, 20),
  ];
  return p;
};

describe('flattening still pictures', () => {
  const pictures: Record<string, RgbaImage> = {
    'photo-a.png': gradient(256, 402),
    'photo-b.png': gradient(300, 402, 40, 7),
    'photo-c.png': gradient(256, 402, 90, 33),
    'glass.png': flat(120, 80, [250, 40, 90, 128]),
    'tint.png': flat(60, 60, [10, 200, 30, 77]),
    'patch.png': flat(60, 60, [200, 180, 20, 255]),
  };
  const assets = (path: string) => pictures[path] ?? status.assets(path);
  const memoryOf = (p: Project) =>
    pictureMemory(styleOf(compile(p, assets, status.skeleton, { optimize: false }).bytes));
  /** `p` compiled for the band, after checking it draws what its layers draw, at two times. */
  const sameFrame = (p: Project) => {
    const band = compile(p, assets, status.skeleton);
    const layered = compile(p, assets, status.skeleton, { uncut: true }).face;
    for (const time of ['10:08:00', '23:59:59']) {
      const shown = render(parse(band.bytes), { time }).rgb565;
      expect(shown).toEqual(render(layered, { time }).rgb565);
    }
    return band.bytes;
  };

  it('merge the pictures under the time into one opaque background, drawn as the layers draw', () => {
    const bytes = sameFrame(stacked());
    const style = styleOf(bytes);
    const [background] = stills(bytes);
    if (background?.type !== WidgetType.Static) throw new Error('no background');
    const raster = style.images[background.image]!;
    expect([raster.format, raster.width, raster.height]).toEqual([ImageFormat.RGB565, 256, 402]);
    expect(stills(bytes)).toHaveLength(2);
  });

  it('hold one panel of pictures under the time, as a face of the background alone does', () => {
    const p = stacked();
    const alone = { ...p, style: [p.style[0]!, ...p.style.slice(5)] };
    expect(memoryOf(p)).toBe(memoryOf(alone));
  });

  it('merge the pictures between two changing widgets over the union of their boxes', () => {
    const p = stacked();
    p.style.push(picture('patch', 'patch.png', 40, 20));
    const bytes = sameFrame(p);
    const top = stills(bytes).at(-1)!;
    const raster = styleOf(bytes).images[top.image]!;
    expect([top.x, top.y, raster.width, raster.height]).toEqual([10, 20, 90, 60]);
    expect(stills(bytes)).toHaveLength(2);
  });

  it('keep see-through pictures over one another layered, since one layer cannot draw them', () => {
    const p = stacked();
    p.style.push(seeThrough('more-glass', 'glass.png', 0, 0));
    expect(stills(sameFrame(p))).toHaveLength(3);
  });

  it('flatten the skeleton pictures it keeps byte for byte once the project adds an element', () => {
    const layered = compile(stacked(), assets, status.skeleton, { uncut: true }).face;
    const kept = styleOf(serialize(layered)).widgets.map((w, reuse): Element => ({
      kind: 'keep',
      id: `kept${reuse}`,
      reuse,
      type: WidgetType[w.type] ?? `Type${w.type}`,
    }));
    const keptAod = aod(layered)!.widgets.map((w, reuse): Element => ({
      kind: 'keep',
      id: `aod${reuse}`,
      reuse,
      type: WidgetType[w.type] ?? `Type${w.type}`,
    }));
    const p = { ...status.project, style: kept, aod: keptAod };
    const appended = { ...p, style: [...kept, picture('patch', 'patch.png', 40, 20)] };
    const compiled = (q: Project) => compile(q, assets, serialize(layered)).bytes;
    expect(() => compiled(p)).toThrow(/picture_memory/);
    expect(stills(compiled(appended))).toHaveLength(2);
  });
});

describe('safety', () => {
  it('refuses picture memory over 800 KiB unless allowBigMemory', () => {
    const p = clone(status.project);
    fullPanel(p, 3); // 3 × 205,888 B on top of PHOSPHOR's 332,860
    const unoptimized = { optimize: false };
    expect(() => compile(p, status.assets, status.skeleton, unoptimized)).toThrow(/picture_memory/);
    const r = compile(p, status.assets, status.skeleton, { ...unoptimized, allowBigMemory: true });
    expect(r.warnings.join()).toMatch(/picture_memory/);
  });

  it('refuses a reused vendor Rule moved across the panel edge, keeps an unchanged one', () => {
    const bytes = new Uint8Array(readFileSync(stockPath(66)));
    const { project, assets } = decompile(bytes, { skeleton: 'skeleton.bin' });
    const load = (path: string) => assets.get(path)!;
    expect(() => compile(project, load, bytes)).not.toThrow(); // 00066 ships edge-crossing diagonals
    const rule = project.style.find((e) => e.kind === 'rule')!;
    Object.assign(rule, { y2: (rule.kind === 'rule' ? rule.y2 : 0) + 1 });
    expect(() => compile(project, load, bytes)).toThrow(/boot loop/);
  });

  it('decompile of a face without an AOD throws a FormatError', () => {
    const face = parse(new Uint8Array(readFileSync(stockPath(69))));
    face.entries = face.entries.filter((e) => !e.path.endsWith('aod.bin'));
    expect(() => decompile(serialize(face), { skeleton: 69 })).toThrow(/no aod\.bin/);
  });

  it('rejects skeleton and asset paths outside the project', () => {
    const dir = join(tmp, 'escape');
    cpSync(join(PROJECTS, 'phosphor-status'), dir, { recursive: true });
    const write = (p: Project) => writeFileSync(join(dir, 'face.json'), JSON.stringify(p));
    write({ ...clone(status.project), skeleton: '../skeleton.bin' });
    expect(() => loadProject(dir)).toThrow(/inside/);
    const p = clone(status.project);
    Object.assign(p.style[0]!, { image: '../face.json' });
    write(p);
    const loaded = loadProject(dir);
    expect(() => loaded.assets('../face.json')).toThrow(/inside/);
  });
});

/** A PNG whose IHDR says w×h with `raw` as its inflated pixel data. */
const png = (w: number, h: number, raw: Uint8Array) => {
  const b = Buffer.from(encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) }));
  const ihdr = b.indexOf('IHDR') + 4;
  b.writeUInt32BE(w, ihdr);
  b.writeUInt32BE(h, ihdr + 4);
  const idat = b.indexOf('IDAT');
  const z = deflateSync(raw);
  const head = b.subarray(0, idat - 4);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(z.length);
  return Buffer.concat([
    head,
    len,
    Buffer.from('IDAT'),
    z,
    Buffer.alloc(4),
    b.subarray(b.indexOf('IEND') - 4),
  ]);
};

describe('PNG decoder', () => {
  const ok = encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(200) });

  it('round-trips a small image', () => {
    expect(decodePng(ok).data[0]).toBe(200);
  });
  it('rejects truncated pixel data', () => {
    expect(() => decodePng(png(4, 4, new Uint8Array(10)))).toThrow(/needs 68/);
  });
  it('rejects images larger than 4096 a side', () => {
    expect(() => decodePng(png(5000, 5000, new Uint8Array(1)))).toThrow(/at most 4096×4096/);
  });
  it('rejects a truncated chunk and a non-PNG', () => {
    expect(() => decodePng(ok.subarray(0, ok.length - 20))).toThrow(/truncated PNG/);
    expect(() => decodePng(new Uint8Array(16))).toThrow(/not a PNG/);
  });
  it('stops inflating a zlib bomb', () => {
    expect(() => decodePng(png(2, 2, new Uint8Array(50_000_000)))).toThrow(
      /Cannot create a Buffer|larger than|maxOutputLength|needs/
    );
  });
});

describe('zip', () => {
  it('computes the same CRC-32 as zlib', () => {
    const data = new TextEncoder().encode('fit3 studio ✓');
    expect(crc32(data)).toBe(zlibCrc32(data));
  });
});

const fit3 = (...args: string[]) => {
  const r = spawnSync('bun', [join(ROOT, 'scripts/fit3.ts'), ...args], {
    encoding: 'utf8',
    cwd: ROOT,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
};

describe('CLI (bun fit3)', () => {
  it('builds a project to the shipped bytes', () => {
    const out = join(tmp, 'status.bin');
    const r = fit3(
      'build',
      join(PROJECTS, 'phosphor-status'),
      '-o',
      out,
      '--json',
      '--no-optimize'
    );
    expect(r.status).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, faceId: 201, warnings: [] });
    expect(sha(readFileSync(out))).toBe(SHIPPED['phosphor-status']);
  });

  it('validates a project and a .bin', () => {
    expect(fit3('validate', join(PROJECTS, 'phosphor-linhas')).status).toBe(0);
    expect(fit3('validate', stockPath(69)).status).toBe(0);
  });

  it('reports a broken face.json as errors', () => {
    const dir = join(tmp, 'broken');
    mkdirSync(dir);
    writeFileSync(join(dir, 'face.json'), '{"format":"fit3-face"}');
    const r = fit3('validate', dir, '--json');
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining(['$.version: must be 1']),
    });
  });

  it('exports a FitFace zip', () => {
    const out = join(tmp, 'linhas.zip');
    expect(fit3('export', join(PROJECTS, 'phosphor-linhas'), '--zip', '-o', out).status).toBe(0);
    const zip = readFileSync(out);
    expect(zip.includes('assets/SM-R390_00202_256x402.bin')).toBe(true);
    expect(zip.includes('fitface/project.json')).toBe(true);
  });

  it('renders a project to a panel-sized PNG, and the AOD apart from the style', () => {
    const [shownPng, aodPng] = [join(tmp, 'face.png'), join(tmp, 'aod.png')];
    const project = join(PROJECTS, 'phosphor-status');
    expect(fit3('render', project, '-o', shownPng, '--time', '21:47').status).toBe(0);
    expect(fit3('render', project, '-o', aodPng, '--aod').status).toBe(0);
    const [shown, dimmed] = [decodePng(readFileSync(shownPng)), decodePng(readFileSync(aodPng))];
    expect([shown.width, shown.height]).toEqual([256, 402]);
    expect(Buffer.from(shown.data).equals(Buffer.from(dimmed.data))).toBe(false);
  });

  it('starts a project from stock 69, then builds it', () => {
    const dir = join(tmp, 'new');
    const made = fit3('new', dir, '--json');
    expect(made.status).toBe(0);
    expect(JSON.parse(made.out)).toMatchObject({ faceId: 201, skeleton: 69 });
    const started = JSON.parse(readFileSync(join(dir, 'face.json'), 'utf8'));
    expect(started.preview).toBeUndefined();
    expect(started.style[1]).toMatchObject({ kind: 'digit', format: 'rgb565' });
    expect(fit3('build', dir).status).toBe(0);
  });

  it('starts a blank project: a black background and the AOD, which builds', () => {
    const dir = join(tmp, 'blank');
    expect(fit3('new', dir, '--blank', '--id', '230').status).toBe(0);
    const started = JSON.parse(readFileSync(join(dir, 'face.json'), 'utf8'));
    expect(started).toMatchObject({ faceId: 230, skeleton: 69 });
    expect(started.preview).toBeUndefined();
    expect(started.style).toMatchObject([
      { kind: 'image', id: 'background', image: 'background.png' },
    ]);
    expect(started.aod.length).toBeGreaterThan(0);
    const background = decodePng(readFileSync(join(dir, 'assets/background.png')));
    expect(new Set(background.data.filter((_, i) => i % 4 !== 3))).toEqual(new Set([0]));
    expect(fit3('build', dir).status).toBe(0);
  });

  it('decompiles a custom face onto itself as skeleton', () => {
    const bin = join(tmp, 'status.bin');
    const dir = join(tmp, 'decompiled');
    expect(fit3('decompile', bin, dir).status).toBe(0);
    expect(existsSync(join(dir, 'skeleton.bin'))).toBe(true);
    const out = join(tmp, 'again.bin');
    expect(fit3('build', dir, '-o', out).status).toBe(0);
    expect(sha(readFileSync(out))).toBe(SHIPPED['phosphor-status']);
  });

  it('leaves no folder behind when decompile fails', () => {
    const dir = join(tmp, 'failed');
    expect(fit3('decompile', join(PROJECTS, 'phosphor-status/face.json'), dir).status).toBe(1);
    expect(existsSync(dir)).toBe(false);
  });

  it('reports errors as JSON and usage with exit 2', () => {
    const r = fit3('build', join(tmp, 'nowhere'), '--json');
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out).ok).toBe(false);
    expect(fit3('frobnicate').status).toBe(2);
  });
});

describe('stock store', () => {
  it.each([
    ['https://vas.samsungapps.com/vas/x', true],
    ['https://samsungapps.com/', true],
    ['https://evilsamsungapps.com/', false],
    ['https://samsungapps.com.evil.io/', false],
    ['http://vas.samsungapps.com/', false],
    ['not a url', false],
  ])('isStoreUrl(%s) is %s', (url, ok) => {
    expect(isStoreUrl(url)).toBe(ok);
  });

  it('signs a request with base64(SHA1(appId + "GALAXYAPPSAPI"))', () => {
    expect(storeHash('com.samsung.fit3watchface.sm_r390_0069')).toBe(
      'vDCk0sXZTwrRgYdcnFNrv/fPrJQ='
    );
  });
});
