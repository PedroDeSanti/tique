import { PANEL_HEIGHT, PANEL_WIDTH, type RgbaImage } from '@fit3/format';
import { render, type Area } from '@fit3/render';
import type { RuleElement, TextElement } from '@fit3/project';
import { describe, expect, test } from 'vitest';

import { DOT_COLOURS, dotDigitStyle, dotLook, LARGE } from '@/lib/dot-digits';
import { withFont, type Revision } from '@/lib/edit';
import { ready, tryEntry } from '@/lib/gallery';
import { decodePng, encodePng } from '@/lib/png';
import { loadProject, tryRevision, type ReadFile } from '@/lib/project';
import { resampled } from '@/lib/resample';
import {
  canResize,
  draggedBox,
  familySizes,
  fontOfFamily,
  nearestFont,
  scaledBox,
  scaledElement,
  selectionBox,
  sizedBox,
  steppedFont,
  tryResize,
  type Resize,
} from '@/lib/resize';
import { transformedPixels } from '@/lib/transform-preview';
import type { BoundFont } from '@/lib/text-styles';
import { styleAsGroup, withAdded } from '@/lib/widget-style';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

const BOX = { x1: 10, y1: 20, x2: 29, y2: 29 };

const PLAIN = { keepAspect: true, fromCentre: false };
const FREE = { keepAspect: false, fromCentre: false };

const FONTS: BoundFont[] = [
  { font: { selector: 0, size: 24 }, label: 'MiSans 24' },
  { font: { selector: 0, size: 40 }, label: 'MiSans 40' },
  { font: { selector: 3, size: 16 }, label: 'Roboto Medium 16' },
];

const DOUBLED: Resize = {
  from: { x1: 0, y1: 0, x2: 99, y2: 49 },
  to: { x1: 0, y1: 0, x2: 199, y2: 99 },
};

const text: TextElement = {
  kind: 'text',
  id: 'steps',
  source: 'Steps',
  x: 10,
  y: 10,
  width: 40,
  height: 20,
  font: { selector: 3, size: 16 },
  color: '#ffffff',
  align: 'left',
  numberFormat: 0,
};

const rule: RuleElement = {
  kind: 'rule',
  id: 'bar',
  source: 'Battery',
  x: 10,
  y: 40,
  x2: 90,
  y2: 40,
  thickness: 4,
  color: '#ffffff',
  rounded: false,
};

describe('dragging a resize handle', () => {
  test('an edge moves one side', () => {
    expect(draggedBox(BOX, 'e', { dx: 5, dy: 9 }, PLAIN)).toEqual({ ...BOX, x2: 34 });
    expect(draggedBox(BOX, 'n', { dx: 5, dy: -4 }, PLAIN)).toEqual({ ...BOX, y1: 16 });
  });

  test('a corner keeps the aspect ratio, following the axis dragged the most', () => {
    expect(draggedBox(BOX, 'se', { dx: 20, dy: 1 }, PLAIN)).toEqual({
      x1: 10,
      y1: 20,
      x2: 49,
      y2: 39,
    });
    expect(draggedBox(BOX, 'nw', { dx: -20, dy: 0 }, PLAIN)).toEqual({
      x1: -10,
      y1: 10,
      x2: 29,
      y2: 29,
    });
  });

  test('a corner moves freely with Shift held', () => {
    expect(draggedBox(BOX, 'se', { dx: 20, dy: 1 }, FREE)).toEqual({ ...BOX, x2: 49, y2: 30 });
  });

  test('Alt scales from the centre, moving both sides', () => {
    expect(draggedBox(BOX, 'e', { dx: 5, dy: 0 }, { ...PLAIN, fromCentre: true })).toEqual({
      ...BOX,
      x1: 5,
      x2: 34,
    });
    expect(
      draggedBox(BOX, 'se', { dx: 10, dy: 0 }, { keepAspect: true, fromCentre: true })
    ).toEqual({
      x1: 0,
      y1: 15,
      x2: 39,
      y2: 34,
    });
  });

  test('the box never turns inside out', () => {
    expect(draggedBox(BOX, 'w', { dx: 100, dy: 0 }, FREE)).toEqual({ ...BOX, x1: 29 });
  });
});

describe('scaling a group', () => {
  test('each member keeps its place in the group box and scales its size', () => {
    const group: Resize = {
      from: { x1: 0, y1: 0, x2: 99, y2: 99 },
      to: { x1: 50, y1: 0, x2: 99, y2: 49 },
    };
    expect(scaledBox({ x1: 60, y1: 20, x2: 79, y2: 39 }, group)).toEqual({
      x1: 80,
      y1: 10,
      x2: 89,
      y2: 19,
    });
  });

  test('a picture centred on its anchor shifts by half its new width', () => {
    const image = { kind: 'image', id: 'logo', x: 0, y: 0, image: 'logo.png' } as const;
    const box = { x1: 100, y1: 0, x2: 119, y2: 9 };
    const wider: Resize = { from: box, to: { x1: 100, y1: 0, x2: 139, y2: 19 } };
    expect(scaledElement(image, { box, alignCode: 2 }, wider, FONTS)).toMatchObject({
      x: 10,
      y: 0,
    });
    expect(scaledElement(image, { box, alignCode: 1 }, wider, FONTS)).toMatchObject({ x: 0, y: 0 });
  });

  test('text snaps to the nearest bound font, its box growing with the font', () => {
    const box = { x1: 10, y1: 10, x2: 49, y2: 29 };
    expect(
      scaledElement(
        text,
        { box, alignCode: 1 },
        { from: box, to: { x1: 10, y1: 10, x2: 129, y2: 69 } },
        FONTS
      )
    ).toMatchObject({
      x: 10,
      width: 100,
      height: 50,
      font: { selector: 0, size: 40 },
    });
    expect(
      scaledElement(
        text,
        { box, alignCode: 1 },
        { from: box, to: { x1: 10, y1: 10, x2: 89, y2: 29 } },
        FONTS
      )
    ).toMatchObject({
      width: 40,
      height: 20,
      font: { selector: 3, size: 16 },
    });
  });

  test('a font size button steps to the next size of the same family', () => {
    const misans = { selector: 0, size: 24 };
    expect(steppedFont(FONTS, misans, 1)).toEqual({ selector: 0, size: 40 });
    expect(steppedFont(FONTS, misans, -1)).toBeUndefined();
    expect(steppedFont(FONTS, { selector: 0, size: 40 }, -1)).toEqual(misans);
  });

  test('a family lists its sizes, and switching to it keeps the nearest size', () => {
    expect(familySizes(FONTS, 'MiSans').map((bound) => bound.font.size)).toEqual([24, 40]);
    expect(fontOfFamily(FONTS, 'MiSans', 30)).toEqual({ selector: 0, size: 24 });
    expect(fontOfFamily(FONTS, 'Nothing', 30)).toBeUndefined();
  });

  test('the nearest font keeps the family on a tie', () => {
    expect(nearestFont(FONTS, { selector: 0, size: 24 }, 20)).toEqual({ selector: 0, size: 24 });
    expect(nearestFont(FONTS, { selector: 3, size: 16 }, 20)).toEqual({ selector: 3, size: 16 });
    expect(nearestFont(FONTS, { selector: 3, size: 16 }, 33)).toEqual({ selector: 0, size: 40 });
  });

  test('a progress line scales its length and its thickness across it', () => {
    const box = { x1: 0, y1: 38, x2: 99, y2: 41 };
    expect(scaledElement(rule, { box, alignCode: 0 }, DOUBLED, FONTS)).toMatchObject({
      x: 20,
      y: 80,
      x2: 180,
      y2: 80,
      thickness: 8,
    });
    const longer: Resize = { from: DOUBLED.from, to: { x1: 0, y1: 0, x2: 199, y2: 49 } };
    expect(scaledElement(rule, { box, alignCode: 0 }, longer, FONTS)).toMatchObject({
      x2: 180,
      thickness: 4,
    });
  });

  test('one placed element or one whole group can be resized', () => {
    const grouped = [rule, { ...text, group: 'g' }, { ...text, id: 'b', group: 'g' }];
    expect(canResize(grouped, [0])).toBe(true);
    expect(canResize(grouped, [1, 2])).toBe(true);
    expect(canResize(grouped, [0, 1])).toBe(false);
    expect(canResize([text], [0])).toBe(false);
    expect(canResize([{ kind: 'keep', id: 'k', reuse: 0, type: 'Arc' }], [0])).toBe(false);
  });
});

const stock = async (id: number) => {
  const bin = corpusFace(id);
  if (!bin) throw new Error(`no stock face ${id}`);
  return bin;
};

const panel = () => new Uint8ClampedArray(PANEL_WIDTH * PANEL_HEIGHT * 4);

const red = (pixels: Uint8ClampedArray, x: number, y: number) =>
  pixels.set([255, 0, 0, 255], (y * PANEL_WIDTH + x) * 4);

describe('previewing a transform', () => {
  test('stretches the pixels only the selection draws, over the face without it', () => {
    const without = panel();
    const shown = panel();
    red(shown, 0, 0);
    const preview = transformedPixels(shown, without, {
      from: { x1: 0, y1: 0, x2: 1, y2: 0 },
      to: { x1: 10, y1: 0, x2: 13, y2: 0 },
    });
    const isRed = (x: number) => preview[x * 4] === 255;
    expect([0, 10, 11, 12, 13].map(isRed)).toEqual([false, true, true, false, false]);
  });
});

async function phosphor() {
  const { project, face } = await loadProject(nodeReader(PHOSPHOR), stock);
  return { revision: { project, face }, boxes: render(face).boxes };
}

/** `read` with `pictures` written among the assets. */
const withWritten =
  (read: ReadFile, pictures: ReadonlyMap<string, RgbaImage>): ReadFile =>
  async (path) => {
    const picture = pictures.get(path.replace(/^assets\//, ''));
    return picture ? encodePng(picture) : read(path);
  };

const LOGO = { kind: 'image', id: 'logo', x: 100, y: 200, image: 'weekday/0.png' } as const;

interface Step {
  readonly revision: Revision;
  readonly read: ReadFile;
}

async function phosphorWithLogo(): Promise<Step> {
  const plain = await loadProject(nodeReader(PHOSPHOR), stock);
  const project = { ...plain.project, style: [...plain.project.style, LOGO] };
  const read = nodeReader(PHOSPHOR);
  const trial = await tryRevision(read, stock, project, new Map());
  if (!trial.ok) throw new Error(trial.problems.join('\n'));
  return { revision: trial.revision, read };
}

/** The logo of `step` resized to `width` × `height`, and a reader of the folder it leaves. */
async function logoResized({ revision, read }: Step, width: number, height: number): Promise<Step> {
  const index = revision.project.style.length - 1;
  const boxes = render(revision.face).boxes;
  const from: Area = boxes[index] ?? { x1: 0, y1: 0, x2: 0, y2: 0 };
  const trial = await tryResize(revision, {
    list: 'style',
    indices: [index],
    boxes,
    resize: { from, to: sizedBox(from, width, height) },
    resampling: 'smooth',
    read,
    fetchStock: stock,
  });
  if (!trial.ok) throw new Error(trial.problems.join('\n'));
  return {
    revision: trial.revision,
    read: withWritten(read, trial.pictures),
  };
}

const logoOf = ({ revision }: Step) => revision.project.style.at(-1);

describe.skipIf(!corpusFace(69))('resizing pictures from their originals', () => {
  test('resamples from the originals, so shrinking and growing back loses nothing', async () => {
    const start = await phosphorWithLogo();
    const original = await decodePng(await start.read('assets/weekday/0.png'));
    const quarter = await logoResized(
      start,
      Math.round(original.width / 4),
      Math.round(original.height / 4)
    );
    expect(logoOf(quarter)).toMatchObject({ originals: ['weekday/0.png'] });

    const half = await logoResized(quarter, original.width / 2, original.height / 2);
    const halfLogo = logoOf(half);
    const halfPath = halfLogo?.kind === 'image' ? halfLogo.image : '';
    const halfPicture = await decodePng(await half.read(`assets/${halfPath}`));
    expect(halfPicture).toEqual(
      resampled(original, original.width / 2, original.height / 2, 'smooth')
    );

    const back = await logoResized(half, original.width, original.height);
    expect(logoOf(back)).toMatchObject({ image: 'weekday/0.png' });
    expect(logoOf(back)).not.toHaveProperty('originals', expect.anything());
    expect(await decodePng(await back.read('assets/weekday/0.png'))).toEqual(original);
  });
});

describe.skipIf(!corpusFace(69))('trying a resize on PHOSPHOR STATUS', () => {
  const TIME = [1, 2, 3, 4];

  test('shrinks the four time digits into the same new pictures, compiled', async () => {
    const { revision, boxes } = await phosphor();
    const from = { x1: 0, y1: 34, x2: 255, y2: 129 };
    const trial = await tryResize(revision, {
      list: 'style',
      indices: TIME,
      boxes,
      resize: { from, to: { ...from, x2: 127, y2: 81 } },
      resampling: 'auto',
      read: nodeReader(PHOSPHOR),
      fetchStock: stock,
    });
    if (!trial.ok) throw new Error(trial.problems.join('\n'));
    const digits = TIME.map((index) => trial.revision.project.style[index]);
    const pictures = digits.map((digit) => (digit && 'images' in digit ? digit.images : []));
    const units = pictures[3] ?? [];
    expect(units).toHaveLength(10);
    for (const paths of pictures) expect(paths).toEqual(units.slice(0, paths.length));
    const original = await decodePng(await nodeReader(PHOSPHOR)('assets/time/0.png'));
    const zero = trial.pictures.get(pictures[0]?.[0] ?? '');
    expect(zero).toMatchObject({
      width: Math.round(original.width / 2),
      height: Math.round(original.height / 2),
    });
    expect(digits.map((digit) => digit && 'x' in digit && digit.x)).toEqual([0, 30, 70, 100]);
  });

  test('places a member that draws nothing now by where it is placed', async () => {
    const { revision, boxes } = await phosphor();
    const from = { x1: 0, y1: 34, x2: 255, y2: 129 };
    const trial = await tryResize(revision, {
      list: 'style',
      indices: TIME,
      boxes: boxes.with(1, null),
      resize: { from, to: { ...from, x2: 127, y2: 81 } },
      resampling: 'auto',
      read: nodeReader(PHOSPHOR),
      fetchStock: stock,
    });
    if (!trial.ok) throw new Error(trial.problems.join('\n'));
    const digits = TIME.map((index) => trial.revision.project.style[index]);
    const [tens, units] = digits.map((digit) => (digit && 'images' in digit ? digit.images : []));
    expect(tens).toEqual(units?.slice(0, 3));
    expect(digits.map((digit) => digit && 'x' in digit && digit.x)).toEqual([0, 30, 70, 100]);
  });

  test('grows a picture past the panel and past four panels, and refuses one past 4096', async () => {
    const { revision, boxes } = await phosphor();
    const from = boxes[0] ?? { x1: 0, y1: 0, x2: 0, y2: 0 };
    const resizedTo = (to: Area) =>
      tryResize(revision, {
        list: 'style',
        indices: [0],
        boxes,
        resize: { from, to },
        resampling: 'sharp',
        read: nodeReader(PHOSPHOR),
        fetchStock: stock,
      });
    const past = await resizedTo({ ...from, x2: from.x2 + 10 });
    if (!past.ok) throw new Error(past.problems.join('\n'));
    expect(past.revision.project.style[0]).toMatchObject({ image: 'bg-266x402.png' });
    const wide = await resizedTo({ ...from, x2: from.x1 + 1256 });
    if (!wide.ok) throw new Error(wide.problems.join('\n'));
    expect(wide.revision.project.style[0]).toMatchObject({ image: 'bg-1257x402.png' });
    expect(await resizedTo({ ...from, x2: from.x1 + 4096 })).toEqual({
      ok: false,
      problems: ['bg-4097x402.png would be 4097×402, larger than the 4096×4096 a picture can be'],
    });
  });

  test('changes a text font and lets the face catch up', async () => {
    const { revision } = await phosphor();
    const changed = withFont(revision, 'style', 5, { selector: 0, size: 24 });
    expect(changed.project.style[5]).toMatchObject({ font: { selector: 0, size: 24 } });
    expect(changed.faceBehind).toBe(true);
  });
});

const dotTimeIn = (colourName: string) => {
  const colour = DOT_COLOURS.find(({ name }) => name === colourName);
  if (!colour) throw new Error(`no dot colour ${colourName}`);
  return ready(dotDigitStyle(dotLook(LARGE, colour)));
};

/** PHOSPHOR STATUS with the large phosphor dot time added as a group, then shrunk to 190 × 52. */
async function shrunkDotTime() {
  const { revision } = await phosphor();
  const trial = await tryEntry(dotTimeIn('phosphor'), 'time', revision);
  if (!trial.ok) throw new Error('the dot time could not be added');
  const group = styleAsGroup(trial.style, revision.project.style, 'time', (path) => path);
  const withDots = withAdded(trial.base, group, trial.face);
  const indices = group.map((_, i) => revision.project.style.length + i);
  const boxes = render(withDots.face).boxes;
  const from = selectionBox(boxes, indices);
  if (!from) throw new Error('the dot time draws nothing');
  const shrunk = await tryResize(withDots, {
    list: 'style',
    indices,
    boxes,
    resize: { from, to: sizedBox(from, 190, 52) },
    resampling: 'auto',
    read: withWritten(nodeReader(PHOSPHOR), trial.style.pictures),
    fetchStock: stock,
  });
  if (!shrunk.ok) throw new Error(shrunk.problems.join('\n'));
  return { ...shrunk, indices, from };
}

/** The lengths of the runs of lit pixels along `line`. */
const runsOf = (line: readonly boolean[]) =>
  line
    .map((on) => (on ? '1' : '0'))
    .join('')
    .split('0')
    .filter(Boolean)
    .map((run) => run.length);

/** The lengths of the lit runs along every row and every column of `picture`. */
function litRuns(picture: RgbaImage): Set<number> {
  const lit = (x: number, y: number) => (picture.data[(y * picture.width + x) * 4 + 3] ?? 0) > 0;
  const xs = Array.from({ length: picture.width }, (_, x) => x);
  const ys = Array.from({ length: picture.height }, (_, y) => y);
  const rows = ys.map((y) => xs.map((x) => lit(x, y)));
  const columns = xs.map((x) => ys.map((y) => lit(x, y)));
  return new Set([...rows, ...columns].flatMap(runsOf));
}

describe.skipIf(!corpusFace(69))('resizing a time drawn in the dot font', () => {
  test('draws it again on the widest grid that fits, every dot the same size', async () => {
    const { revision, pictures, indices, from } = await shrunkDotTime();
    const drawn = selectionBox(render(revision.face).boxes, indices);
    expect(drawn).toEqual(sizedBox(from, 174, 48));
    expect(pictures.size).toBe(10);
    for (const picture of pictures.values()) expect([...litRuns(picture)]).toEqual([6]);
  });

  test('keeps its box when it is recoloured after', async () => {
    const { revision, indices } = await shrunkDotTime();
    const box = selectionBox(render(revision.face).boxes, indices);
    const trial = await tryEntry(dotTimeIn('amber'), 'time', revision, indices);
    if (!trial.ok) throw new Error(trial.problems.join('\n'));
    expect(selectionBox(render(trial.face).boxes, trial.added)).toEqual(box);
  });
});
