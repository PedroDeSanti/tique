import { afterAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import '@/ui/styles.css';

import { openPhosphor, panelElement } from './phosphor';

const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const;

/** 44 px, less what subpixel layout rounds off. */
const MIN_TOUCH_TARGET = 43.5;

const DESKTOP = { width: 1440, height: 900 } as const;

function overflowingElements(): string[] {
  return [...document.querySelectorAll<HTMLElement>('body *')]
    .filter((element) => {
      const box = element.getBoundingClientRect();
      const shown =
        box.width > 0 && box.height > 0 && !element.closest('[data-testid="stage"], .sr-only');
      return shown && (box.left < -0.5 || box.right > window.innerWidth + 0.5);
    })
    .map(
      (element) => `${element.tagName} ${element.getAttribute('aria-label') ?? element.className}`
    );
}

/** The island's own padding, which is all that may lie past its last button. */
const HEADER_PADDING = 4.5;

/** How far the header's last button ends short of the header's right edge. */
function emptyHeaderEnd(): number {
  const header = document.querySelector('[data-testid="title-island"]');
  const lastButton = [...(header?.querySelectorAll('button') ?? [])].at(-1);
  if (!header || !lastButton) throw new Error('no header');
  return header.getBoundingClientRect().right - lastButton.getBoundingClientRect().right;
}

const smallTargets = (buttons: readonly Element[]) =>
  buttons
    .filter((button) => {
      const box = button.getBoundingClientRect();
      return box.width < MIN_TOUCH_TARGET || box.height < MIN_TOUCH_TARGET;
    })
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

function touch(type: string, pointerId: number, x: number, y: number) {
  const stage = document.querySelector('[data-testid="stage"]');
  stage?.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
      button: 0,
    })
  );
}

afterAll(async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
});

describe('the phone layout', () => {
  test.each(PHONES)(
    'fits $width × $height with 44 px targets, a zoom menu and a layers sheet',
    async (phone) => {
      await page.viewport(phone.width, phone.height);
      const screen = await render(<App />);
      await expect.element(screen.getByTestId('title')).toBeVisible();
      expect(emptyHeaderEnd()).toBeLessThanOrEqual(HEADER_PADDING);
      await openPhosphor(`phosphor-phone-${phone.width}`);
      await expect.element(screen.getByRole('button', { name: 'Layers' })).toBeVisible();
      await expect.element(screen.getByLabelText('Watch face preview')).toBeVisible();

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(phone.width);
      expect(overflowingElements()).toEqual([]);
      expect(smallTargets(screen.getByRole('button').elements())).toEqual([]);
      expect(emptyHeaderEnd()).toBeLessThanOrEqual(HEADER_PADDING);
      const panel = panelElement().getBoundingClientRect();
      expect(panel.left).toBeGreaterThanOrEqual(0);
      expect(panel.right).toBeLessThanOrEqual(phone.width);

      await screen.getByTestId('zoom').click();
      const zoomItems = screen.getByRole('menuitem');
      await expect.element(zoomItems.first()).toBeVisible();
      await expect.poll(() => smallTargets(zoomItems.elements())).toEqual([]);
      expect(overflowingElements()).toEqual([]);
      await userEvent.keyboard('{Escape}');
      await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();

      await screen.getByRole('button', { name: 'Layers' }).click();
      const sheet = screen.getByRole('dialog', { name: 'Layers' });
      await expect.element(sheet.getByRole('button', { name: 'Hide donut' })).toBeVisible();
      expect(smallTargets(sheet.getByRole('button').elements())).toEqual([]);
      expect(overflowingElements()).toEqual([]);
      await page.viewport(DESKTOP.width, DESKTOP.height);
    }
  );

  test('pans and zooms with two fingers', async () => {
    await page.viewport(390, 844);
    const screen = await render(<App />);
    await openPhosphor('phosphor-touch');
    await expect.element(screen.getByLabelText('Watch face preview')).toBeVisible();
    const before = panelElement().getBoundingClientRect();

    touch('pointerdown', 1, 200, 400);
    touch('pointerdown', 2, 250, 400);
    touch('pointermove', 1, 170, 380);
    touch('pointermove', 2, 220, 380);
    touch('pointerup', 1, 170, 380);
    touch('pointerup', 2, 220, 380);
    await expect
      .poll(() => panelElement().getBoundingClientRect().left)
      .toBeCloseTo(before.left - 30, 3);

    touch('pointerdown', 1, 150, 400);
    touch('pointerdown', 2, 250, 400);
    touch('pointermove', 1, 100, 400);
    touch('pointermove', 2, 300, 400);
    touch('pointerup', 1, 100, 400);
    touch('pointerup', 2, 300, 400);
    await expect
      .poll(() => panelElement().getBoundingClientRect().width)
      .toBeCloseTo(before.width * 2, 1);
    await page.viewport(DESKTOP.width, DESKTOP.height);
  });
});
