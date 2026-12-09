import { PANEL_WIDTH } from '@fit3/format';
import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import '@/ui/styles.css';

import { faceCanvas, openPhosphor } from './phosphor';

interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

const panelRect = () => faceCanvas().getBoundingClientRect();

const panelScale = () => panelRect().width / PANEL_WIDTH;

const panelPointAt = ({ x, y }: ScreenPoint): ScreenPoint => {
  const rect = panelRect();
  return { x: (x - rect.left) / panelScale(), y: (y - rect.top) / panelScale() };
};

const screenPointOfPixel = (x: number, y: number): ScreenPoint => {
  const rect = panelRect();
  return { x: rect.left + (x + 0.5) * panelScale(), y: rect.top + (y + 0.5) * panelScale() };
};

function stage(): HTMLElement {
  const element = document.querySelector('[data-testid="stage"]');
  if (!(element instanceof HTMLElement)) throw new Error('no stage');
  return element;
}

function wheel(at: ScreenPoint, init: WheelEventInit) {
  stage().dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      ...init,
    })
  );
}

function hover(at: ScreenPoint) {
  faceCanvas().dispatchEvent(
    new PointerEvent('pointermove', { bubbles: true, clientX: at.x, clientY: at.y })
  );
}

describe('the viewport', () => {
  test('zooms at the cursor with Ctrl and the wheel, and the readout follows the transform', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-zoom');
    await screen.getByRole('radio', { name: '2×' }).click();
    await expect.element(screen.getByTestId('zoom')).toHaveTextContent('200%');

    const cursor = screenPointOfPixel(40, 300);
    const before = panelPointAt(cursor);
    wheel(cursor, { deltaY: -200, ctrlKey: true });
    await expect.poll(panelScale).toBeGreaterThan(2);
    const after = panelPointAt(cursor);
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.y).toBeCloseTo(before.y, 3);

    hover(screenPointOfPixel(201, 17));
    await expect.element(screen.getByTestId('readout')).toHaveTextContent('201, 17');

    const left = panelRect().left;
    wheel(cursor, { deltaX: 120 });
    await expect.poll(() => panelRect().left).toBeCloseTo(left - 120, 3);

    await userEvent.keyboard('3');
    await expect.element(screen.getByTestId('zoom')).toHaveTextContent('300%');
    await screen.getByRole('button', { name: 'Fit' }).click();
    await expect.poll(panelScale).toBeLessThan(3);
  });
});
