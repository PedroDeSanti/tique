import { runsOf, type Element, type Project } from '@fit3/project';
import { describe, expect, test } from 'vitest';

import type { Revision } from '@/lib/edit';
import {
  canGroup,
  extendedTo,
  groupMembers,
  groupOf,
  grouped,
  sameLayers,
  soleIndex,
  ungrouped,
} from '@/lib/groups';

const image = (id: string, group?: string): Element => ({
  kind: 'image',
  id,
  x: 0,
  y: 0,
  image: `${id}.png`,
  ...(group === undefined ? {} : { group }),
});

const STYLE = [image('bg'), image('h', 'time'), image('m', 'time'), image('a'), image('b')];

function revisionOf(style: Element[]): Revision {
  const project: Project = {
    format: 'fit3-face',
    version: 1,
    name: 'groups',
    faceId: 201,
    skeleton: 69,
    style,
    aod: [image('aod')],
  };
  return { project, face: { version: 4, headerReserved: new Uint8Array(14), entries: [] } };
}

const groupsIn = (revision: Revision) => revision.project.style.map((e) => e.group);

describe('layer groups', () => {
  test('runs put consecutive members of a group together and every other layer alone', () => {
    const runs = runsOf(STYLE, (e) => e.group).map((r) => [r.group, r.items.map((e) => e.id)]);
    expect(runs).toEqual([
      [undefined, ['bg']],
      ['time', ['h', 'm']],
      [undefined, ['a']],
      [undefined, ['b']],
    ]);
  });

  test('a member brings its whole group, a layer of no group only itself', () => {
    expect(groupMembers(STYLE, 2)).toEqual([1, 2]);
    expect(groupMembers(STYLE, 3)).toEqual([3]);
    expect(groupMembers(STYLE, 99)).toEqual([99]);
    expect(groupOf(STYLE, [2, 1])).toBe('time');
    expect(groupOf(STYLE, [1])).toBeUndefined();
  });

  test('groups two or more consecutive layers of no group under a free name', () => {
    expect(canGroup(STYLE, [4, 3])).toBe(true);
    expect(canGroup(STYLE, [3])).toBe(false);
    expect(canGroup(STYLE, [0, 3])).toBe(false);
    expect(canGroup(STYLE, [2, 3])).toBe(false);

    const before = revisionOf([...STYLE, image('c', 'group 1')]);
    expect(groupsIn(grouped(before, 'style', [3, 4]))).toEqual([
      undefined,
      'time',
      'time',
      'group 2',
      'group 2',
      'group 1',
    ]);
    expect(grouped(before, 'style', [0, 1])).toBe(before);
  });

  test('ungroups a whole group only', () => {
    const before = revisionOf(STYLE);
    expect(groupsIn(ungrouped(before, 'style', [1, 2]))).toEqual(Array(5).fill(undefined));
    expect(groupsIn(ungrouped(before, 'style', [2]))).toEqual(Array(5).fill(undefined));
    expect(ungrouped(before, 'style', [2, 3])).toBe(before);
    expect(ungrouped(before, 'style', [3])).toBe(before);
    expect(JSON.stringify(ungrouped(before, 'style', [1, 2]).project)).not.toContain('"group"');
  });

  test('a Shift-click stretches the selection over both, to whole groups at each end', () => {
    const style = [...STYLE, image('x', 'more'), image('y', 'more')];
    expect(extendedTo(style, [5, 6], [3])).toEqual([3, 4, 5, 6]);
    expect(extendedTo(style, [4], [2])).toEqual([1, 2, 3, 4]);
    expect(extendedTo(style, [0], [5])).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(extendedTo(style, [], [4])).toEqual([4]);
  });

  test('names a sole selected layer and compares selections in any order', () => {
    expect(soleIndex([3])).toBe(3);
    expect(soleIndex([3, 4])).toBeUndefined();
    expect(sameLayers([2, 1], [1, 2])).toBe(true);
    expect(sameLayers([1], [1, 2])).toBe(false);
  });
});
