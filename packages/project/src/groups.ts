// Layer groups: elements that share a `group` move and fold together in the editor (schema.ts, Base).

/** Consecutive items in one group, or an item of no group on its own. */
export interface Run<T> {
  readonly group: string | undefined;
  readonly items: readonly T[];
}

/** `items` in runs, by the group `groupIn` puts each in. */
export function runsOf<T>(items: readonly T[], groupIn: (item: T) => string | undefined): Run<T>[] {
  const runs: { group: string | undefined; items: T[] }[] = [];
  for (const item of items) {
    const group = groupIn(item);
    const last = runs.at(-1);
    if (group !== undefined && last?.group === group) last.items.push(item);
    else runs.push({ group, items: [item] });
  }
  return runs;
}
