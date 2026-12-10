/**
 * Where the app finds what Samsung made: first the fit3-archive mirror, which keeps the stock faces,
 * the firmware and its font pack for when Samsung's servers are gone, then the dev server, which
 * reads the local corpus or Samsung's store.
 *
 * @module
 */

import { errorMessage } from '@fit3/format';

/** The archive's base URL; the browser tests set it empty to stay on the local dev server. */
const ARCHIVE: string =
  import.meta.env.VITE_FIT3_ARCHIVE ?? 'https://pedrodesanti.github.io/fit3-archive';

/** Where a file of the archive, such as `stock/catalogue.json`, can be fetched, in order. */
export function sourcesOf(archived: string, devApi: string): string[] {
  return [
    ...(ARCHIVE ? [`${ARCHIVE}/${archived}`] : []),
    ...(import.meta.env.DEV ? [`/api/${devApi}`] : []),
  ];
}

/** The first of `urls` that answers, or an error naming why each one did not. */
export async function fetchFirst(
  urls: readonly string[],
  failures: string[] = []
): Promise<Response> {
  const [url, ...rest] = urls;
  if (url === undefined) throw new Error(failures.join('; ') || 'no source to fetch from');
  const answer = await fetch(url).then(
    async (res) => (res.ok ? res : `${url}: ${(await res.text()) || `HTTP ${res.status}`}`),
    (e: unknown) => `${url}: ${errorMessage(e)}`
  );
  return answer instanceof Response ? answer : fetchFirst(rest, [...failures, answer]);
}
