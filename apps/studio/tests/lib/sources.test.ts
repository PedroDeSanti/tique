import { afterEach, describe, expect, test, vi } from 'vitest';

import { fetchFirst } from '@/lib/sources';
import { fetchStockTimes } from '@/lib/stock';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(answers: Record<string, Response | Error>): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const answer = answers[url];
    if (answer instanceof Error || answer === undefined) throw answer ?? new Error('offline');
    return answer;
  });
  return asked;
}

describe('fetching from the first source that has it', () => {
  test('takes the first answer and does not ask the sources after it', async () => {
    const asked = stubFetch({
      archive: new Response('not here', { status: 404 }),
      dev: new Response('face'),
      later: new Response('unused'),
    });
    expect(await (await fetchFirst(['archive', 'dev', 'later'])).text()).toBe('face');
    expect(asked).toEqual(['archive', 'dev']);
  });

  test('says why every source failed', async () => {
    stubFetch({ archive: new Error('offline'), dev: new Response('', { status: 502 }) });
    await expect(fetchFirst(['archive', 'dev'])).rejects.toThrow('archive: offline; dev: HTTP 502');
  });

  test('names a plain-text reason, not an html error page', async () => {
    stubFetch({
      archive: new Response('<html>404</html>', {
        status: 404,
        headers: { 'content-type': 'text/html' },
      }),
      dev: new Response('no font pack', { status: 404, headers: { 'content-type': 'text/plain' } }),
    });
    await expect(fetchFirst(['archive', 'dev'])).rejects.toThrow(
      'archive: HTTP 404; dev: no font pack'
    );
  });
});

describe('where a stock face is fetched from', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('the archive mirror first, then the dev server', async () => {
    vi.stubEnv('VITE_FIT3_ARCHIVE', 'https://mirror');
    vi.resetModules();
    const asked = stubFetch({});
    const { fetchStock } = await import('@/lib/stock');
    await expect(fetchStock(69)).rejects.toThrow('/api/stock/69: offline');
    expect(asked).toEqual(['https://mirror/stock/SM-R390_00069_256x402.bin', '/api/stock/69']);
  });
});

describe('the stock time index', () => {
  test('keeps the faces with a look, and drops what is malformed', async () => {
    const index = [
      { id: 13, name: 'Wish', styles: [{ style: 0, colour: '#1884f3' }, { style: 'x' }] },
      { id: 14, name: 'No looks', styles: [] },
      { id: '15', name: 'Bad id', styles: [{ style: 0, colour: '#fff' }] },
    ];
    vi.stubGlobal('fetch', async () => Response.json(index));
    expect(await fetchStockTimes()).toEqual([
      { id: 13, name: 'Wish', looks: [{ style: 0, colour: '#1884f3' }] },
    ]);
  });
});
