import type { Element, Project } from '@fit3/project';
import { describe, expect, test } from 'vitest';

import type { Revision } from '@/lib/edit';
import {
  canGroup,
  extendedTo,
  groupMembers,
  groupOf,
  grouped,
  runsOf,
  span,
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
    expect(groupMembers(STYLE, 99)).toEqual([]);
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
    expect(ungrouped(before, 'style', [1])).toBe(before);
    expect(JSON.stringify(ungrouped(before, 'style', [1, 2]).project)).not.toContain('"group"');
  });

  test('a Shift-click stretches the selection from its anchor to the farthest layer clicked', () => {
    expect(span(3, 1)).toEqual([3, 2, 1]);
    expect(extendedTo([3], [0])).toEqual([3, 2, 1, 0]);
    expect(extendedTo([3, 2], [5, 6])).toEqual([3, 4, 5, 6]);
    expect(extendedTo([], [4])).toEqual([4]);
  });
});
