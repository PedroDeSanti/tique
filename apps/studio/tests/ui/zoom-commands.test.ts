import { describe, expect, test } from 'vitest';

import { ZOOM_COMMANDS, zoomCommandFor } from '@/ui/zoom-commands';

/** The key a shown shortcut stands for: the minus sign is the hyphen key. */
const shownKey = (shortcut: string) => (shortcut === '−' ? '-' : shortcut);

describe('the zoom commands', () => {
  test('each key runs one command', () => {
    const keys = ZOOM_COMMANDS.flatMap((command) => command.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test('the key a command shows runs it', () => {
    for (const command of ZOOM_COMMANDS)
      expect(zoomCommandFor(shownKey(command.shortcut))).toBe(command);
  });

  test('= zooms in like +, and other keys zoom nothing', () => {
    expect(zoomCommandFor('=')).toBe(zoomCommandFor('+'));
    expect(zoomCommandFor('5')).toBeUndefined();
  });
});
