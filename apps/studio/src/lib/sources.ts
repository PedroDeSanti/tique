/**
 * Where the app finds what Samsung made: first the fit3-archive mirror, which keeps the stock faces,
 * the firmware and its font pack for when Samsung's servers are gone, then the dev server, which
 * reads the local corpus or Samsung's store.
 *
 * @module
 */

import { errorMessage } from '@fit3/format';

const ARCHIVE: string =
  import.meta.env.VITE_FIT3_ARCHIVE ?? 'https://pedrodesanti.github.io/fit3-archive';

/** The URLs to try for `archived`, in order: the archive mirror, then `/api/<devApi>` in dev. */
export function sourcesOf(archived: string, devApi: string): string[] {
  return [
    ...(ARCHIVE ? [`${ARCHIVE}/${archived}`] : []),
    ...(import.meta.env.DEV ? [`/api/${devApi}`] : []),
  ];
}

/** A failed response's plain-text body, such as the dev server's reasons; not an HTML error page. */
async function plainReason(res: Response): Promise<string> {
  return res.headers.get('content-type')?.startsWith('text/plain') ? res.text() : '';
}

/** The first of `urls` that answers, or an error naming why each one did not. */
export function fetchFirst(urls: readonly string[]): Promise<Response> {
  return firstAnswer(urls, []);
}

async function firstAnswer(
  urls: readonly string[],
  failures: readonly string[]
): Promise<Response> {
  const [url, ...rest] = urls;
  if (url === undefined) throw new Error(failures.join('; ') || 'no source to fetch from');
  const answer = await fetch(url).then(
    async (res) => (res.ok ? res : `${url}: ${(await plainReason(res)) || `HTTP ${res.status}`}`),
    (e: unknown) => `${url}: ${errorMessage(e)}`
  );
  return answer instanceof Response ? answer : firstAnswer(rest, [...failures, answer]);
}
