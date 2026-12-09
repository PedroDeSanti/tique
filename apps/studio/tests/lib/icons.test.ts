import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import { ICONS, ICONS_MODULE, iconsModule } from '../../scripts/icons.ts';

describe('the icons module', () => {
  test('is what scripts/icons.ts writes', () => {
    expect(readFileSync(ICONS_MODULE, 'utf8')).toBe(iconsModule());
  });

  test('exports exactly the listed icons', () => {
    const exported = [
      ...readFileSync(ICONS_MODULE, 'utf8').matchAll(/export function (\w+)\(props: IconProps\)/g),
    ].map((m) => m[1]);
    expect(exported).toEqual(ICONS);
  });
});
