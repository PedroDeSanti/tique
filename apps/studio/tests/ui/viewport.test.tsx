import { PANEL_WIDTH } from '@fit3/format';
import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import { ZOOM_COMMANDS } from '@/ui/zoom-commands';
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

const RIGHT_BUTTON = 2;

const grid = () => document.querySelector('[data-testid="pixel-grid"]');

const gridOpacityNow = () => Number(grid()?.getAttribute('data-opacity'));

function mouse(type: string, button: number, at: ScreenPoint) {
  stage().dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'mouse',
      button,
      clientX: at.x,
      clientY: at.y,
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
    await screen.getByTestId('zoom').click();
    await screen.getByRole('menuitem', { name: '200%' }).click();
    await expect.element(screen.getByTestId('zoom')).toHaveTextContent('200%');

    const cursor = screenPointOfPixel(40, 300);
    const before = panelPointAt(cursor);
    wheel(cursor, { deltaY: -200, ctrlKey: true });
    await expect.poll(panelScale).toBeGreaterThan(2);
    const after = panelPointAt(cursor);
    const drawnOnDevicePixels = 1 / panelScale();
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(drawnOnDevicePixels);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(drawnOnDevicePixels);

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

  test('lists every zoom with the key that does it', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-zoom-menu');
    const zoom = screen.getByTestId('zoom');
    const choose = async (name: string) => {
      await zoom.click();
      await screen.getByRole('menuitem', { name }).click();
      await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
    };
    await zoom.click();
    const items = screen.getByRole('menuitem');
    await expect.element(items.first()).toBeVisible();
    expect(items.elements().map((item) => item.textContent)).toEqual(
      ZOOM_COMMANDS.map((command) => `${command.label}${command.shortcut}`)
    );
    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();

    await choose('800%');
    await expect.element(zoom).toHaveTextContent('800%');
    await choose('Zoom out');
    await expect.element(zoom).toHaveTextContent('600%');
    await userEvent.keyboard('4');
    await expect.element(zoom).toHaveTextContent('400%');
    await userEvent.keyboard('+');
    await expect.element(zoom).toHaveTextContent('500%');
    await choose('Zoom to fit');
    await expect
      .element(screen.getByRole('button', { name: 'Fit' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  test('pans on a right-drag, and offers no context menu on the stage', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-right-drag');
    await expect.element(screen.getByLabelText('Watch face preview')).toBeVisible();
    const before = panelRect();

    mouse('pointerdown', RIGHT_BUTTON, { x: 700, y: 400 });
    mouse('pointermove', RIGHT_BUTTON, { x: 660, y: 430 });
    mouse('pointerup', RIGHT_BUTTON, { x: 660, y: 430 });
    await expect.poll(() => panelRect().left).toBeCloseTo(before.left - 40, 3);
    expect(panelRect().top).toBeCloseTo(before.top + 30, 3);

    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    stage().dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  test('shows the pixel grid only from 600%, fainter just above it', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-grid');

    await userEvent.keyboard('4');
    await expect.element(screen.getByTestId('zoom')).toHaveTextContent('400%');
    expect(grid()).toBeNull();

    await userEvent.keyboard('8');
    await expect.poll(grid).not.toBeNull();
    const at800 = gridOpacityNow();
    await userEvent.keyboard('+');
    await expect.poll(gridOpacityNow).toBeGreaterThan(at800);
  });
});
