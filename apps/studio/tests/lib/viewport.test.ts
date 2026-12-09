import { describe, expect, test } from 'vitest';

import {
  CRISP_MIN_SCALE,
  crispScale,
  onDevicePixels,
  fitViewport,
  keepOnStage,
  MAX_SCALE,
  MIN_SCALE,
  MIN_VISIBLE,
  pinchViewport,
  wheelIntent,
  zoomAt,
  type Point,
  type Viewport,
} from '@/lib/viewport';

const STAGE = { width: 1000, height: 800 };
const CONTENT = { width: 100, height: 200 };
const PLAIN_WHEEL = {
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
};

const contentPointUnder = (view: Viewport, at: Point): Point => ({
  x: (at.x - view.x) / view.scale,
  y: (at.y - view.y) / view.scale,
});

describe('the viewport math', () => {
  test('fit takes the largest scale that fits the open area and centres the content there', () => {
    const insets = { top: 0, right: 0, bottom: 200, left: 400 };
    expect(fitViewport(STAGE, CONTENT, insets)).toEqual({ scale: 3, x: 400 + 150, y: 0 });
  });

  test('zooming at a point keeps the content point under it', () => {
    const view = { scale: 2, x: 30, y: 40 };
    const at = { x: 130, y: 240 };
    const zoomed = zoomAt(view, at, 5);
    expect(zoomed.scale).toBe(5);
    expect(contentPointUnder(zoomed, at)).toEqual(contentPointUnder(view, at));
  });

  test('zoom is clamped to its range', () => {
    const view = { scale: 1, x: 0, y: 0 };
    expect(zoomAt(view, { x: 0, y: 0 }, 1000).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, { x: 0, y: 0 }, 0.001).scale).toBe(MIN_SCALE);
  });

  test('a pan never takes the content off the stage', () => {
    const farLeft = keepOnStage({ scale: 2, x: -5000, y: 5000 }, STAGE, CONTENT);
    expect(farLeft).toEqual({ scale: 2, x: MIN_VISIBLE - 200, y: STAGE.height - MIN_VISIBLE });
    const inside = { scale: 2, x: 10, y: 20 };
    expect(keepOnStage(inside, STAGE, CONTENT)).toEqual(inside);
  });

  test('a pinch scales by the spread and keeps the content point under the fingers', () => {
    const start = { scale: 2, x: 0, y: 0 };
    const from: [Point, Point] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ];
    const to: [Point, Point] = [
      { x: 50, y: 300 },
      { x: 250, y: 300 },
    ];
    const pinched = pinchViewport(start, from, to);
    expect(pinched.scale).toBe(4);
    expect(contentPointUnder(pinched, { x: 150, y: 300 })).toEqual(
      contentPointUnder(start, { x: 150, y: 100 })
    );
  });

  test('the wheel pans, and zooms with Ctrl or Cmd, faster on a trackpad', () => {
    expect(wheelIntent({ ...PLAIN_WHEEL, deltaX: 5, deltaY: 10 }, STAGE)).toEqual({
      kind: 'pan',
      dx: -5,
      dy: -10,
    });
    expect(wheelIntent({ ...PLAIN_WHEEL, deltaY: 3, deltaMode: 1, shiftKey: true }, STAGE)).toEqual(
      {
        kind: 'pan',
        dx: -48,
        dy: 0,
      }
    );
    const trackpadPinch = wheelIntent({ ...PLAIN_WHEEL, deltaY: -10, ctrlKey: true }, STAGE);
    const mouseWheel = wheelIntent({ ...PLAIN_WHEEL, deltaY: -100, metaKey: true }, STAGE);
    expect(trackpadPinch).toEqual({ kind: 'zoom', factor: Math.exp(0.1) });
    expect(mouseWheel).toEqual({ kind: 'zoom', factor: Math.exp(0.25) });
  });
});

const isWholeDevicePixels = (cssPixels: number, ratio: number) =>
  Math.abs(cssPixels * ratio - Math.round(cssPixels * ratio)) < 1e-9;

describe('crisp drawing', () => {
  test('rounds a zoom from the crisp zoom to whole device pixels per content pixel', () => {
    const ratio = 2.625;
    expect(isWholeDevicePixels(crispScale(7.3, ratio), ratio)).toBe(true);
    expect(crispScale(CRISP_MIN_SCALE - 0.3, ratio)).toBe(CRISP_MIN_SCALE - 0.3);
  });

  test('puts the corner on a device pixel and keeps the scale', () => {
    const ratio = 2.625;
    const view = onDevicePixels({ scale: 7.3, x: 10.17, y: -3.41 }, ratio);
    expect(view.scale).toBe(7.3);
    expect(isWholeDevicePixels(view.x, ratio)).toBe(true);
    expect(isWholeDevicePixels(view.y, ratio)).toBe(true);
  });
});
