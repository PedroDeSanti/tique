/**
 * Open a project folder in the browser: read `face.json`, decode every PNG it names, fetch its
 * skeleton and compile it with `@fit3/project`, exactly as `bun fit3 build` does.
 *
 * @module
 */

import { parse, validate, type Face, type Issue, type RgbaImage } from '@fit3/format';
import { compile, CompileError, parseProject, ProjectError, type Project } from '@fit3/project';
import { render } from '@fit3/render';

import type { Revision } from './edit.ts';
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
 * `project` compiled with the folder `read` reaches for its skeleton and pictures, `pictures` among
 * them by `assets/`-relative path. Throws {@link ProjectLoadError}.
 */
async function compiledProject(
  project: Project,
  read: ReadFile,
  fetchStock: FetchStock,
  pictures: ReadonlyMap<string, RgbaImage>
): Promise<CompiledProject> {
  const fail = (e: unknown): never => {
    throw new ProjectLoadError(e instanceof CompileError ? e.problems : [message(e)], project);
  };
  const decoded = new Map(pictures);
  await Promise.all(
    assetPaths(project)
      .filter((p) => !pictures.has(p))
      .map(async (p) => {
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
      {
        renderPreview: (face) => ({ width: 256, height: 402, data: render(face).rgba }),
        uncut: true,
      }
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

/** Load and compile the project `read` reaches. Throws {@link ProjectLoadError}. */
export async function loadProject(
  read: ReadFile,
  fetchStock: FetchStock
): Promise<CompiledProject> {
  return compiledProject(await parsedProject(read), read, fetchStock, new Map());
}

/** A candidate project as the compiler sees it: the revision it makes, or why the band refuses it. */
export type RevisionTrial =
  | { readonly ok: true; readonly revision: Revision }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * `project` compiled as the folder `read` reaches would compile it with `pictures` added to its
 * assets, to try an edit before anything is written.
 */
export async function tryRevision(
  read: ReadFile,
  fetchStock: FetchStock,
  project: Project,
  pictures: ReadonlyMap<string, RgbaImage>
): Promise<RevisionTrial> {
  try {
    const { face } = await compiledProject(project, read, fetchStock, pictures);
    return { ok: true, revision: { project, face } };
  } catch (e) {
    return { ok: false, problems: e instanceof ProjectLoadError ? e.problems : [message(e)] };
  }
}

/** An opened `.bin`: its model and `validate` issues. Throws when it does not parse. */
export function openBin(bytes: Uint8Array): { face: Face; issues: Issue[] } {
  return { face: parse(bytes), issues: validate(bytes) };
}
