import { afterEach, describe, expect, test, vi } from 'vitest';

import { fetchFirst } from '@/lib/sources';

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
});
