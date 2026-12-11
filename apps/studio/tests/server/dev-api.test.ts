import { describe, expect, test } from 'vitest';

import { derivedFile } from '../../server/dev-api.ts';

describe('the derived files the dev API serves', () => {
  test('are the time index, the previews and the time pictures', () => {
    expect(derivedFile('/stock/time.json')).toBe('time.json');
    expect(derivedFile('/stock/previews/13.png')).toBe('previews/13.png');
    expect(derivedFile('/stock/time/13-2.png')).toBe('time/13-2.png');
  });

  test('refuse any other path', () => {
    const paths = [
      '/stock/../time.json',
      '/stock/time/../../package.json',
      '/stock/%2e%2e/time.json',
      '/stock/time/%2e%2e%2f1-0.png',
      '/stock/time/1-0.png.bak',
      '/stock/previews/1.png.bak',
      '/stock/time.json.bak',
    ];
    expect(paths.filter((path) => derivedFile(path) !== undefined)).toEqual([]);
  });
});
