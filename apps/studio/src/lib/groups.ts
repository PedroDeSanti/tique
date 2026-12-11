/**
 * Layer groups: elements that share a `group` move, fold and hide together in the editor. A group's
 * members sit next to each other in their list, and the compiler ignores groups.
 *
 * @module
 */

import { runsOf, type Element } from '@fit3/project';

import type { ElementList, Revision } from './edit.ts';

/** The layers that move with the element at `index`: its group's members, or itself alone. */
export function groupMembers(elements: readonly Element[], index: number): readonly number[] {
  const runs = runsOf([...elements.keys()], (i) => elements[i]?.group);
  return runs.find((run) => run.group !== undefined && run.items.includes(index))?.items ?? [index];
}

/** The one layer of `indices`, when it holds exactly one. */
export const soleIndex = (indices: readonly number[]): number | undefined =>
  indices.length === 1 ? indices[0] : undefined;

/** Whether `a` and `b` hold the same layers, in any order. */
export const sameLayers = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((index) => b.includes(index));

/** The group whose members are exactly `indices`, if they are one. */
export function groupOf(
  elements: readonly Element[],
  indices: readonly number[]
): string | undefined {
  const [first] = indices;
  if (first === undefined || !sameLayers(groupMembers(elements, first), indices)) return undefined;
  return elements[first]?.group;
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

function freeGroupName(elements: readonly Element[]): string {
  const taken = new Set(elements.map((element) => element.group));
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

/**
 * `revision` with the group of `indices` of `list` undone, when they all belong to one: the whole
 * group, or members picked inside it.
 */
export function ungrouped(revision: Revision, list: ElementList, indices: readonly number[]) {
  const elements = revision.project[list];
  const [first] = indices;
  const members = first === undefined ? [] : groupMembers(elements, first);
  const inOneGroup =
    groupOf(elements, members) !== undefined && indices.every((index) => members.includes(index));
  return inOneGroup ? withGroup(revision, list, members, undefined) : revision;
}

/**
 * `selected` stretched as a Shift-click on the layers `indices` stretches it: every layer from the
 * lowest to the highest of both, widened at each end to whole groups.
 */
export function extendedTo(
  elements: readonly Element[],
  selected: readonly number[],
  indices: readonly number[]
): readonly number[] {
  const all = [...selected, ...indices];
  if (all.length === 0) return selected;
  const low = Math.min(...groupMembers(elements, Math.min(...all)));
  const high = Math.max(...groupMembers(elements, Math.max(...all)));
  return Array.from({ length: high - low + 1 }, (_, i) => low + i);
}
