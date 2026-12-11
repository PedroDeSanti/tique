/**
 * Reordering layers. A list's element order is its draw order, and the compiler fixes part of it
 * (`validateProject`): elements that reuse a stock widget keep the skeleton's order, beneath every
 * appended one. So only appended elements move, among themselves, and a group moves as one.
 *
 * @module
 */

import { runsOf, type Element } from '@fit3/project';

import { withBlockAt, type ElementList } from './edit.ts';
import { groupMembers } from './groups.ts';

/** A step up or down the draw order, or all the way to the top or the bottom. */
export type LayerMove = 'forward' | 'backward' | 'front' | 'back';

/** The layers `indices` move as: them with the rest of their groups, when that is one unbroken run. */
export function blockOf(
  elements: readonly Element[],
  indices: readonly number[]
): readonly number[] | undefined {
  const block = [...new Set(indices.flatMap((index) => groupMembers(elements, index)))].toSorted(
    (a, b) => a - b
  );
  const [first] = block;
  if (first === undefined) return undefined;
  return block.every((index, i) => index === first + i && index in elements) ? block : undefined;
}

const keepsStockPlaces = (before: readonly Element[], after: readonly Element[]) =>
  before.every((element, index) => element.reuse === undefined || after[index] === element);

function keepsGroupsTogether(elements: readonly Element[]): boolean {
  const groups = runsOf(elements, (element) => element.group).flatMap(({ group }) =>
    group === undefined ? [] : [group]
  );
  return new Set(groups).size === groups.length;
}

/** The places, as indices among the other elements, `block` can take and still compile; its own among them. */
export function placesFor(elements: readonly Element[], block: readonly number[]): number[] {
  const places = Array.from({ length: elements.length - block.length + 1 }, (_, place) => place);
  return places.filter((place) => {
    const after = withBlockAt(elements, block, place);
    return keepsStockPlaces(elements, after) && keepsGroupsTogether(after);
  });
}

/** The place `move` takes `block` of `elements` to, or `undefined` when it cannot go that way. */
export function placeAfter(
  elements: readonly Element[],
  block: readonly number[],
  move: LayerMove
): number | undefined {
  const [start = 0] = block;
  const places = placesFor(elements, block);
  const above = places.filter((place) => place > start);
  const below = places.filter((place) => place < start);
  if (move === 'forward') return above[0];
  if (move === 'front') return above.at(-1);
  return move === 'backward' ? below.at(-1) : below[0];
}

/** Why the layers `indices` of `list` keep their place in the draw order, when they must. */
export function whyFixed(
  list: ElementList,
  elements: readonly Element[],
  indices: readonly number[]
): string | undefined {
  if (indices.length === 0) return undefined;
  if (list === 'aod') return 'The always-on display keeps the stock layers in their order.';
  const block = blockOf(elements, indices);
  if (!block) return 'Select one layer or one group to change its order.';
  const stock = block.some((index) => elements[index]?.reuse !== undefined);
  return stock ? 'Layers from the stock face keep their order; the ones you add move.' : undefined;
}
