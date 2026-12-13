/**
 * Self-checks on a synthetic face: they need no Samsung data, so they always run.
 *
 * @module
 */
import { describe, expect, it } from 'vitest';
import {
  DataSource,
  ImageFormat,
  WidgetType,
  type AnimationWidget,
  type Face,
  type StyleEntry,
  type Widget,
} from '../../format/src/index.ts';
import { box, newCtx } from '../src/core.ts';
import { approxFont, type FontPack } from '../src/font.ts';
import { animationFrame, render } from '../src/index.ts';
import { drawLabel, drawTurnedLabel } from '../src/text.ts';

const RED = 0xf800;
const GREEN = 0x07e0;
const raster = (w: number, h: number, c: number) => ({
  width: w,
  height: h,
  format: ImageFormat.RGB565,
  reserved: 0,
  data: Uint8Array.from({ length: w * h * 2 }, (_, i) => (i & 1 ? c >> 8 : c & 0xff)),
  trailer: new Uint8Array(4),
});
const base = { source: 0, globalIndex: 0 };

function face(widgets: Widget[], images = [raster(4, 4, RED)]): Face {
  const style: StyleEntry = {
    kind: 'style',
    path: './x/style0.bin',
    fontCount: 0,
    fontWordRest: 0,
    widgets,
    images,
  };
  return { version: 4, headerReserved: new Uint8Array(14), entries: [style] };
}

const animation = (x: number, periodMs: number): AnimationWidget => ({
  ...base,
  type: WidgetType.Animation,
  x,
  y: 0,
  mode: 0,
  repeat: 0,
  periodMs,
  frames: [0, 1],
});

const ALIGN_TOP_MID = 2;
const ALIGN_TOP_RIGHT = 3;

const px = (o: { rgb565: Uint16Array }, x: number, y: number) => o.rgb565[y * 256 + x];

describe('render() on a synthetic face', () => {
  it('blits an image, draws a rule and a full ring', () => {
    const out = render(
      face([
        {
          ...base,
          type: WidgetType.Static,
          x: 10,
          y: 10,
          alignCode: 0,
          alignTarget: 0,
          image: 0,
          interaction: 0,
        },
        {
          ...base,
          type: WidgetType.Rule,
          x1: 20,
          y1: 50,
          x2: 120,
          y2: 50,
          color: 0xff00ff00,
          thickness: 4,
          rounded: 0,
        },
        {
          ...base,
          source: DataSource.Battery,
          type: WidgetType.Arc,
          x: 98,
          y: 200,
          width: 60,
          height: 60,
          startAngle: 270,
          endAngle: 630,
          color: 0xffffffff,
          thickness: 6,
          rounded: 1,
        },
      ]),
      { values: { battery: 100 } }
    );
    expect([px(out, 10, 10), px(out, 13, 13), px(out, 14, 14)]).toEqual([RED, RED, 0]);
    expect([px(out, 20, 50), px(out, 119, 48), px(out, 120, 50), px(out, 60, 52)]).toEqual([
      0x07e0, 0x07e0, 0, 0,
    ]);
    const ringLeftAndRightEdges = [px(out, 99, 230), px(out, 156, 229)];
    const ringHole = [px(out, 128, 230), px(out, 128, 215)];
    expect(ringLeftAndRightEdges).toEqual([0xffff, 0xffff]);
    expect(ringHole).toEqual([0, 0]);
    expect(out.approximate).toEqual([]);
  });

  it('flags text drawn without a font pack as approximate', () => {
    const out = render(
      face([
        {
          ...base,
          source: 41,
          type: WidgetType.Pair,
          x: 0,
          y: 0,
          width: 80,
          height: 20,
          alignCode: 1,
          alignTarget: 0,
          color: 0xffffffff,
          font: 0,
          numberFormat: 0,
          dictionaryBase: 0xffff,
        },
      ])
    );
    expect(out.approximate).toEqual(['widget 0: no font pack']);
    expect(out.rgb565.some((c) => c !== 0)).toBe(true);
  });

  it('flags text in a font rebuilt from Roboto as approximate', () => {
    const pair: Widget = {
      ...base,
      source: 41,
      type: WidgetType.Pair,
      x: 0,
      y: 0,
      width: 80,
      height: 20,
      alignCode: 1,
      alignTarget: 0,
      color: 0xffffffff,
      font: 0,
      numberFormat: 0,
      dictionaryBase: 0xffff,
    };
    const binding = {
      kind: 'fontBinding' as const,
      path: './x/font_0.bin',
      selector: 1,
      role: '',
      pixelSize: 20,
      raw: new Uint8Array(92),
    };
    const fonts: FontPack = {
      format: 'fit3-fontpack',
      version: 1,
      firmware: '',
      lang: 'en',
      nandFonts: false,
      map: { '1/20': 0 },
      fonts: [{ lineHeight: 24, baseLine: 5, glyphs: {}, kern: {}, reconstructed: true }],
    };
    const withBinding = face([pair]);
    withBinding.entries.push(binding);
    expect(render(withBinding, { fonts }).approximate).toEqual([
      'widget 0: font_0 (selector 1, 20 px) is rebuilt from Roboto, not read from the watch',
    ]);
  });

  it('flags widget types it does not draw', () => {
    const firmwareBuildsNothingEither: Widget = { ...base, type: WidgetType.Inert8 };
    const out = render(
      face([{ ...base, type: WidgetType.Complication, x: 0, y: 0 }, firmwareBuildsNothingEither])
    );
    expect(out.approximate).toEqual(['widget 0: type 9 is not drawn']);
  });

  it('returns the box each widget was drawn into, aligned boxes and lines included', () => {
    const ruleToAlignTo = 3;
    const out = render(
      face([
        {
          ...base,
          type: WidgetType.Static,
          x: 10,
          y: 20,
          alignCode: 0,
          alignTarget: 0,
          image: 0,
          interaction: 0,
        },
        {
          ...base,
          type: WidgetType.Static,
          x: 2,
          y: 5,
          alignCode: ALIGN_TOP_RIGHT,
          alignTarget: 0,
          image: 0,
          interaction: 0,
        },
        {
          ...base,
          type: WidgetType.Static,
          x: 0,
          y: 4,
          alignCode: ALIGN_TOP_MID,
          alignTarget: 1,
          image: 0,
          interaction: 0,
        },
        {
          ...base,
          type: WidgetType.Rule,
          x1: 0,
          y1: 0,
          x2: 9,
          y2: 0,
          color: -1,
          thickness: 2,
          rounded: 0,
        },
        {
          ...base,
          type: WidgetType.Static,
          x: 0,
          y: 0,
          alignCode: 0,
          alignTarget: 0,
          image: 7,
          interaction: 0,
        },
        { ...base, type: WidgetType.Inert8 },
        {
          ...base,
          type: WidgetType.Pair,
          x: 0,
          y: 1,
          width: 30,
          height: 12,
          alignCode: ALIGN_TOP_MID,
          alignTarget: ruleToAlignTo,
          color: -1,
          font: 0,
          numberFormat: 0,
          dictionaryBase: 0xffff,
        },
      ])
    );
    expect(out.boxes).toEqual([
      { x1: 10, y1: 20, x2: 13, y2: 23 },
      { x1: 12, y1: 25, x2: 15, y2: 28 },
      { x1: 12, y1: 29, x2: 15, y2: 32 },
      { x1: 0, y1: -1, x2: 8, y2: 0 },
      null,
      null,
      { x1: 113, y1: 1, x2: 142, y2: 12 },
    ]);
  });

  it('steps each Animation by its own period when given the elapsed time', () => {
    const fast = animation(0, 100);
    const slow = animation(10, 250);
    const redThenGreen = face([fast, slow], [raster(4, 4, RED), raster(4, 4, GREEN)]);

    expect(animationFrame(fast, { elapsedMs: 120 })).toBe(1);
    expect(animationFrame(slow, { elapsedMs: 120 })).toBe(0);
    expect(animationFrame(fast, { animFrame: 3 })).toBe(1);
    expect(animationFrame(fast, { animFrame: 3, elapsedMs: 0 })).toBe(0);
    expect(animationFrame(animation(0, 0), { elapsedMs: 120 })).toBe(0);
    const out = render(redThenGreen, { elapsedMs: 120 });
    expect([px(out, 0, 0), px(out, 10, 0)]).toEqual([GREEN, RED]);
  });

  it('drops the pixels of hidden widgets but keeps their boxes and what aligns to them', () => {
    const anchor: Widget = {
      ...base,
      type: WidgetType.Static,
      x: 10,
      y: 20,
      alignCode: 0,
      alignTarget: 0,
      image: 0,
      interaction: 0,
    };
    const alignedToAnchor: Widget = { ...anchor, x: 2, y: 5, alignCode: ALIGN_TOP_RIGHT, image: 1 };
    const twoStatics = face([anchor, alignedToAnchor], [raster(4, 4, RED), raster(4, 4, GREEN)]);
    const everything = render(twoStatics);
    const anchorHidden = render(twoStatics, { visible: (i) => i !== 0 });

    expect(anchorHidden.boxes).toEqual(everything.boxes);
    expect([px(anchorHidden, 10, 20), px(anchorHidden, 12, 25)]).toEqual([0, GREEN]);
    expect(render(twoStatics, { visible: () => true }).rgb565).toEqual(everything.rgb565);
  });
});

describe('AM/PM', () => {
  const amPm: Widget = {
    ...base,
    source: DataSource.AmPm,
    type: WidgetType.Sprite,
    x: 0,
    y: 0,
    frames: [0, 0],
  };

  it('hides AM/PM, as a watch on the 24-hour clock does, unless asked to show it', () => {
    expect(render(face([amPm])).boxes[0]).toBeNull();
    expect(px(render(face([amPm]), { amPm: true }), 0, 0)).toBe(RED);
  });
});

/** A 20×2 green hand pivoting on its left end at (128, 200), held at `angle` either way. */
const hand = (source: number, angle: number): Widget => ({
  ...base,
  source,
  type: WidgetType.Hand,
  x: 128,
  y: 199,
  alignCode: 0,
  alignTarget: 0xffff,
  pivotX: 0,
  pivotY: 1,
  startAngle: angle,
  endAngle: angle,
  image: 0,
});
const pointsAt = (widget: Widget, time: string, x: number, y: number) =>
  px(render(face([widget], [raster(20, 2, GREEN)]), { time }), x, y) === GREEN;

describe('hands', () => {
  it('turns a clock hand whose two angles match a whole turn back', () => {
    const second = hand(DataSource.Second, 90);
    expect(pointsAt(second, '10:08:00', 128, 215)).toBe(true);
    expect(pointsAt(second, '10:08:15', 143, 200)).toBe(true);
  });

  it('holds any other hand whose two angles match at that angle', () => {
    expect(pointsAt(hand(DataSource.Battery, 90), '10:08:15', 128, 215)).toBe(true);
  });
});

/** Size and middle of the lit pixels of a 256-wide frame. */
const litBounds = (buf: Uint16Array) => {
  const lit = [...buf.keys()].filter((i) => buf[i]);
  const xs = lit.map((i) => i % 256);
  const ys = lit.map((i) => Math.floor(i / 256));
  return {
    width: Math.max(...xs) - Math.min(...xs) + 1,
    height: Math.max(...ys) - Math.min(...ys) + 1,
    x: (Math.max(...xs) + Math.min(...xs)) / 2,
    y: (Math.max(...ys) + Math.min(...ys)) / 2,
  };
};

describe('turned labels', () => {
  const WHITE = 0xffff;
  const label = { font: approxFont(24), color: WHITE, letterSpace: 0, align: 2 };
  const coords = box(48, 180, 160, 40);
  const turnCentre = { x: 128, y: 200 };

  it('stands a label on end about its centre when turned a quarter turn', () => {
    const flat = newCtx(256, 402);
    drawLabel(flat, label, coords, '12345');
    const turned = newCtx(256, 402);
    drawTurnedLabel(turned, label, coords, '12345', 900);
    const before = litBounds(flat.buf);
    const after = litBounds(turned.buf);
    expect(before.width).toBeGreaterThan(before.height);
    expect(after.height).toBeGreaterThan(after.width);
    const turnedCentre = {
      x: turnCentre.x - (before.y - turnCentre.y),
      y: turnCentre.y + (before.x - turnCentre.x),
    };
    expect(Math.abs(after.x - turnedCentre.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.y - turnedCentre.y)).toBeLessThanOrEqual(2);
  });

  it('draws nothing and covers nothing when turned off the screen', () => {
    const ctx = newCtx(256, 402);
    const offScreen = box(400, 180, 160, 40);
    expect(drawTurnedLabel(ctx, label, offScreen, '12345', 450)).toBeNull();
    expect(ctx.buf.some(Boolean)).toBe(false);
  });
});
