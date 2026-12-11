/**
 * Open a project folder in the browser: read `face.json`, decode every PNG it names, fetch its
 * skeleton and compile it with `@fit3/project`, exactly as `bun fit3 build` does.
 *
 * @module
 */

import { parse, validate, type Face, type Issue, type RgbaImage } from '@fit3/format';
import { compile, CompileError, parseProject, ProjectError, type Project } from '@fit3/project';
import { render } from '@fit3/render';

import { decodePng } from './png.ts';

/** Reads a file of the project folder by its `/`-separated path, such as `assets/bg.png`. */
export type ReadFile = (path: string) => Promise<Uint8Array<ArrayBuffer>>;

/** Fetches a stock face's `.bin` by id, for a numeric `skeleton`. */
export type FetchStock = (id: number) => Promise<Uint8Array<ArrayBuffer>>;

export interface CompiledProject {
  readonly project: Project;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly face: Face;
  readonly warnings: readonly string[];
  /** `validate` of the compiled bytes. */
  readonly issues: readonly Issue[];
}

/** A project that could not be compiled: `project` when face.json at least parsed. */
export class ProjectLoadError extends Error {
  constructor(
    readonly problems: readonly string[],
    readonly project?: Project
  ) {
    super(problems.join('\n'));
  }
}

/** Every asset path `project` names, `assets/`-relative, without repeats. */
export function assetPaths(project: Project): string[] {
  const paths = new Set<string>();
  if (project.preview !== undefined) paths.add(project.preview);
  for (const e of [...project.style, ...project.aod]) {
    if ('image' in e) paths.add(e.image);
    if ('images' in e) for (const p of e.images) paths.add(p);
  }
  return [...paths];
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function parsedProject(read: ReadFile): Promise<Project> {
  try {
    return parseProject(new TextDecoder().decode(await read('face.json')));
  } catch (e) {
    throw new ProjectLoadError(
      e instanceof ProjectError ? e.issues.map((i) => `${i.path}: ${i.message}`) : [message(e)]
    );
  }
}

/**
 * Load and compile the project `read` reaches, or `instead` of its `face.json` with the folder's
 * pictures and skeleton, to try an edit before making it. Throws {@link ProjectLoadError}.
 */
export async function loadProject(
  read: ReadFile,
  fetchStock: FetchStock,
  instead?: Project
): Promise<CompiledProject> {
  const project = instead ?? (await parsedProject(read));
  const fail = (e: unknown): never => {
    throw new ProjectLoadError(e instanceof CompileError ? e.problems : [message(e)], project);
  };
  const decoded = new Map<string, RgbaImage>();
  await Promise.all(
    assetPaths(project).map(async (p) => {
      const bytes = await read(`assets/${p}`).catch((e: unknown) =>
        fail(new Error(`asset ${p}: ${message(e)}`))
      );
      decoded.set(
        p,
        await decodePng(bytes).catch((e: unknown) => fail(new Error(`${p}: ${message(e)}`)))
      );
    })
  );
  const skeleton = await (
    typeof project.skeleton === 'number' ? fetchStock(project.skeleton) : read(project.skeleton)
  ).catch((e: unknown) => fail(new Error(`skeleton ${project.skeleton}: ${message(e)}`)));
  try {
    const out = compile(
      project,
      (p) => {
        const img = decoded.get(p);
        if (!img) throw new Error(`asset ${p} was not loaded`);
        return img;
      },
      skeleton,
      { renderPreview: (face) => ({ width: 256, height: 402, data: render(face).rgba }) }
    );
    return {
      project,
      bytes: out.bytes,
      face: out.face,
      warnings: out.warnings,
      issues: validate(out.bytes),
    };
  } catch (e) {
    return fail(e);
  }
}

/** An opened `.bin`: its model and `validate` issues. Throws when it does not parse. */
export function openBin(bytes: Uint8Array): { face: Face; issues: Issue[] } {
  return { face: parse(bytes), issues: validate(bytes) };
}
