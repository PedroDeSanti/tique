/**
 * Layer groups: elements that share a `group` move, fold and hide together in the editor. A group's
 * members sit next to each other in their list, and the compiler ignores groups.
 *
 * @module
 */

import type { Element } from '@fit3/project';

import type { ElementList, Revision } from './edit.ts';

/** Consecutive items in one group, or an item of no group on its own: one row of the layers. */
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

const groupsOf = (elements: readonly Element[]) => elements.map((element) => element.group);

/** The layers that move with the element at `index`: its group's members, or itself alone. */
export function groupMembers(elements: readonly Element[], index: number): readonly number[] {
  const indices = [...elements.keys()];
  const run = runsOf(indices, (i) => elements[i]?.group).find((r) => r.items.includes(index));
  return run?.items ?? [];
}

const sameLayers = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((index) => b.includes(index));

/** The group whose members are exactly `indices`, if they are one. */
export function groupOf(
  elements: readonly Element[],
  indices: readonly number[]
): string | undefined {
  const [first] = indices;
  const group = first === undefined ? undefined : elements[first]?.group;
  return first !== undefined && sameLayers(groupMembers(elements, first), indices)
    ? group
    : undefined;
}

/** Whether `indices` can become a group: two or more consecutive elements, none in a group yet. */
export function canGroup(elements: readonly Element[], indices: readonly number[]): boolean {
  const sorted = indices.toSorted((a, b) => a - b);
  const [first] = sorted;
  if (first === undefined || sorted.length < 2) return false;
  return sorted.every((index, i) => {
    const element = elements[index];
    return index === first + i && element !== undefined && element.group === undefined;
  });
}

/** `group N`, with the smallest N no element of `elements` uses. */
function freeGroupName(elements: readonly Element[]): string {
  const taken = new Set(groupsOf(elements));
  let n = 1;
  while (taken.has(`group ${n}`)) n++;
  return `group ${n}`;
}

function withGroup(
  revision: Revision,
  list: ElementList,
  indices: readonly number[],
  group: string | undefined
): Revision {
  const elements = revision.project[list].map((element, index) =>
    indices.includes(index) ? { ...element, group } : element
  );
  return { ...revision, project: { ...revision.project, [list]: elements } };
}

/** `revision` with the elements at `indices` of `list` in a new group, when they can be one. */
export function grouped(revision: Revision, list: ElementList, indices: readonly number[]) {
  const elements = revision.project[list];
  if (!canGroup(elements, indices)) return revision;
  return withGroup(revision, list, indices, freeGroupName(elements));
}

/** `revision` with the group whose members are `indices` of `list` undone, when they are one. */
export function ungrouped(revision: Revision, list: ElementList, indices: readonly number[]) {
  if (groupOf(revision.project[list], indices) === undefined) return revision;
  return withGroup(revision, list, indices, undefined);
}

/** The layers from `anchor` to `index`, both included, starting at the anchor. */
export function span(anchor: number, index: number): number[] {
  const step = index >= anchor ? 1 : -1;
  return Array.from({ length: Math.abs(index - anchor) + 1 }, (_, i) => anchor + i * step);
}

/**
 * `selected` stretched as a Shift-click on the layers `indices` stretches it: from its first layer,
 * the anchor, to the farthest of them.
 */
export function extendedTo(
  selected: readonly number[],
  indices: readonly number[]
): readonly number[] {
  const anchor = selected[0] ?? indices[0];
  if (anchor === undefined) return selected;
  const distance = (index: number) => Math.abs(index - anchor);
  const farthest = indices.reduce(
    (far, index) => (distance(index) > distance(far) ? index : far),
    anchor
  );
  return span(anchor, farthest);
}
