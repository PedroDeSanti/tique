import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { compile, parseProject } from '@fit3/project';
import { loadProject as loadNode } from '@fit3/project/node';
import { describe, expect, test } from 'vitest';

import { assetPaths, loadProject, openBin, ProjectLoadError, type ReadFile } from '@/lib/project';

import { corpusFace, nodeReader, PHOSPHOR } from '../support';

const skeleton = corpusFace(69);
const stock = async (id: number) => {
  const bin = corpusFace(id);
  if (!bin) throw new Error(`no stock face ${id}`);
  return bin;
};

const phosphorJson = () => readFileSync(join(PHOSPHOR, 'face.json'), 'utf8');

/** A reader of PHOSPHOR whose face.json is `json`. */
const withFaceJson =
  (json: string): ReadFile =>
  async (path) =>
    path === 'face.json' ? new TextEncoder().encode(json) : nodeReader(PHOSPHOR)(path);

/** A reader of PHOSPHOR that has lost bg.png. */
const withoutBg: ReadFile = async (path) => {
  if (path === 'assets/bg.png') throw new Error('gone');
  return nodeReader(PHOSPHOR)(path);
};

describe('assetPaths', () => {
  test('lists the preview and every image of the style and the AOD once', () => {
    const paths = assetPaths(parseProject(phosphorJson()));
    expect(paths).toContain('preview.png');
    expect(paths).toContain('bg.png');
    expect(paths).toContain('donut/000.png');
    expect(paths.filter((p) => p === 'time/0.png')).toHaveLength(1);
  });
});

describe('loadProject', () => {
  test.skipIf(!skeleton)('compiles PHOSPHOR byte for byte as the CLI does', async () => {
    const ours = await loadProject(nodeReader(PHOSPHOR), stock);
    const cli = loadNode(PHOSPHOR);
    const theirs = compile(cli.project, cli.assets, cli.skeleton);
    expect(ours.bytes).toEqual(theirs.bytes);
    expect(ours.project.name).toBe(cli.project.name);
    expect(ours.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  test('reports a face.json that is not JSON', async () => {
    await expect(loadProject(withFaceJson('{'), stock)).rejects.toBeInstanceOf(ProjectLoadError);
  });

  test('reports schema problems with their JSON paths', async () => {
    const json = JSON.stringify({ ...parseProject(phosphorJson()), faceId: 'x' });
    const error = await loadProject(withFaceJson(json), stock).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProjectLoadError);
    expect(error instanceof ProjectLoadError && error.problems.join('\n')).toContain('$.faceId');
  });

  test('names a missing asset and keeps the parsed project', async () => {
    const error = await loadProject(withoutBg, stock).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProjectLoadError);
    if (!(error instanceof ProjectLoadError)) return;
    expect(error.problems.join('\n')).toContain('bg.png');
    expect(error.project?.name).toBe('PHOSPHOR bitmap');
  });

  test('names a skeleton it cannot fetch', async () => {
    const error = await loadProject(nodeReader(PHOSPHOR), () =>
      Promise.reject(new Error('offline'))
    ).catch((e: unknown) => e);
    expect(error instanceof ProjectLoadError && error.problems[0]).toBe('skeleton 69: offline');
  });
});

describe('openBin', () => {
  test.skipIf(!skeleton)('parses and validates a stock face', () => {
    const { face, issues } = openBin(skeleton ?? new Uint8Array());
    expect(face.entries.length).toBeGreaterThan(0);
    expect(issues.some((i) => i.code === 'face_id_not_custom')).toBe(true);
  });

  test('throws on bytes that are no face', () => {
    expect(() => openBin(new Uint8Array(64))).toThrow('not a Fit3 container');
  });
});
