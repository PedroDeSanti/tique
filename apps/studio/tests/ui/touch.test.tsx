import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { App } from '@/ui/app';
import '@/ui/styles.css';

import { openPhosphor } from './phosphor';

const COARSE = '(pointer: coarse)';

const pointer = { coarse: false };

beforeAll(() => {
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    const list = real(query);
    if (query === COARSE) Object.defineProperty(list, 'matches', { get: () => pointer.coarse });
    return list;
  });
});

afterEach(() => {
  pointer.coarse = false;
});

const menuKeys = () => document.querySelectorAll('[data-slot="dropdown-menu-shortcut"]').length;

describe('the zoom menu', () => {
  test('shows each zoom key with a mouse', async () => {
    const screen = await render(<App />);
    await openPhosphor('phosphor-menu-keys');
    await screen.getByTestId('zoom').click();
    await expect.element(screen.getByRole('menuitem', { name: '100%' })).toBeVisible();
    expect(menuKeys()).toBe(8);
  });

  test('shows no keys on a touch screen', async () => {
    pointer.coarse = true;
    const screen = await render(<App />);
    await openPhosphor('phosphor-menu-no-keys');
    await screen.getByTestId('zoom').click();
    await expect.element(screen.getByRole('menuitem', { name: '100%' })).toBeVisible();
    expect(menuKeys()).toBe(0);
  });
});
