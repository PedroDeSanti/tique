// Node-side project I/O: a project is a folder with face.json and assets/ (PNGs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { RgbaImage } from '../../format/src/index.ts';
import { parseProject, type Assets, type Project } from '../src/index.ts';
import { decodePng, encodePng } from './png.ts';

/** Where `bun run fetch-stock` puts the stock faces (gitignored). */
export const CORPUS = resolve(import.meta.dirname, '../../../corpus/stock');

/** Path of stock face `id` in the corpus. */
export const stockPath = (id: number) =>
  join(CORPUS, `SM-R390_${String(id).padStart(5, '0')}_256x402.bin`);

/** `path` resolved under `base`; throws if it is absolute or climbs out of it (`..`). */
export function inside(base: string, path: string): string {
  const full = resolve(base, path);
  const rel = relative(resolve(base), full);
  if (isAbsolute(path) || !rel || rel.startsWith('..') || isAbsolute(rel))
    throw new Error(`${path} must be a file inside ${base}`);
  return full;
}

export interface LoadedProject {
  dir: string;
  project: Project;
  /** Cached PNG loader for `assets/`. */
  assets: Assets;
  /** The skeleton's bytes. */
  skeleton: Uint8Array;
}

/** Read `dir/face.json`, check it against the schema, and resolve its skeleton. Throws on any problem. */
export function loadProject(dir: string): LoadedProject {
  const file = join(dir, 'face.json');
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const project = parseProject(readFileSync(file, 'utf8'));
  const skel =
    typeof project.skeleton === 'number'
      ? stockPath(project.skeleton)
      : inside(dir, project.skeleton);
  if (!existsSync(skel))
    throw new Error(
      `skeleton ${skel} not found${typeof project.skeleton === 'number' ? ' (run `bun run fetch-stock`)' : ''}`
    );
  const cache = new Map<string, RgbaImage>();
  const assets: Assets = (path) => {
    let img = cache.get(path);
    if (!img) {
      const f = inside(join(dir, 'assets'), path);
      if (!existsSync(f)) throw new Error(`asset ${path} not found in ${join(dir, 'assets')}`);
      img = decodePng(readFileSync(f));
      cache.set(path, img);
    }
    return img;
  };
  return { dir, project, assets, skeleton: new Uint8Array(readFileSync(skel)) };
}

/** Write `face.json` and every asset as PNG under `dir/assets/`. */
export function saveProject(dir: string, project: Project, assets: Map<string, RgbaImage>): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'face.json'), `${JSON.stringify(project, null, 2)}\n`);
  for (const [path, img] of assets) {
    const f = inside(join(dir, 'assets'), path);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, encodePng(img));
  }
}

export { decodePng, encodePng } from './png.ts';
