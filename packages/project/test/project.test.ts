import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync, crc32 as zlibCrc32 } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import {
  aod,
  keepStyles,
  parse,
  serialize,
  setFaceId,
  styles,
  validate,
} from '../../format/src/index.ts';
import { decodePng, encodePng, loadProject, stockPath } from '../node/index.ts';
import {
  compile,
  CompileError,
  crc32,
  decompile,
  validateProject,
  type Project,
} from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const PROJECTS = join(ROOT, 'projects');
/** sha256 of the files shipped to the watch (design/dl/PHOSPHOR-{bitmap,linhas}.bin, 2026-12-09). */
const SHIPPED = {
  'phosphor-status': 'ae868bab5c248aec4b435bbb5991436ed9b159a814535d8c37fae7ddda9a466d',
  'phosphor-linhas': '5a904795fe8f51c2470932cb0cf3463946a229a10ad2d76009835841995b9b47',
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const clone = (p: Project): Project => structuredClone(p);
const tmp = mkdtempSync(join(tmpdir(), 'fit3-project-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const status = loadProject(join(PROJECTS, 'phosphor-status'));
const linhas = loadProject(join(PROJECTS, 'phosphor-linhas'));

describe('face.json schema', () => {
  it('accepts the PHOSPHOR projects', () => {
    expect(validateProject(status.project)).toEqual([]);
    expect(validateProject(linhas.project)).toEqual([]);
  });

  const broken: [string, (p: Project) => void, string][] = [
    ['a stock face id', (p) => (p.faceId = 69), '$.faceId'],
    ['a duplicate id', (p) => (p.style[1]!.id = p.style[0]!.id), '$.style[1].id'],
    [
      'an unknown source name',
      (p) => Object.assign(p.style[1]!, { source: 'Pulse' }),
      '$.style[1].source',
    ],
    [
      'reuse out of skeleton order',
      (p) => Object.assign(p.style[2]!, { reuse: 0 }),
      '$.style[2].reuse',
    ],
    [
      'reuse after an appended element',
      (p) => p.style.push({ ...p.style[0]!, id: 'late' }),
      '$.style[23].reuse',
    ],
    ['an AOD element that does not reuse', (p) => delete p.aod[0]!.reuse, '$.aod[0].reuse'],
    ['a bad colour', (p) => Object.assign(p.style[5]!, { color: 'green' }), '$.style[5].color'],
    [
      'eleven digit images',
      (p) => Object.assign(p.style[2]!, { images: Array(11).fill('x.png') }),
      '$.style[2].images',
    ],
    [
      'a second Animation',
      (p) => p.style.push({ ...p.style.at(-1)!, id: 'donut2' }),
      '$.style[23]',
    ],
    [
      'a flat Rule crossing the top edge (boot loop)',
      (p) =>
        p.style.push({
          kind: 'rule',
          id: 'r',
          source: 'Steps',
          x: 0,
          y: 0,
          x2: 100,
          y2: 0,
          thickness: 4,
          color: '#fff',
          rounded: false,
        }),
      '$.style[23].y',
    ],
    [
      'a diagonal Rule whose end crosses the bottom edge',
      (p) =>
        p.style.push({
          kind: 'rule',
          id: 'r',
          source: 'Steps',
          x: 0,
          y: 300,
          x2: 100,
          y2: 401,
          thickness: 4,
          color: '#fff',
          rounded: false,
        }),
      '$.style[23].y',
    ],
  ];
  it.each(broken)('rejects %s', (_, edit, path) => {
    const p = clone(status.project);
    edit(p);
    expect(validateProject(p).map((i) => i.path)).toContain(path);
  });

  it('rejects a non-object and a wrong version', () => {
    expect(validateProject([])).toHaveLength(1);
    expect(validateProject({ ...status.project, version: 2 }).map((i) => i.path)).toContain(
      '$.version'
    );
  });
});

describe('compile', () => {
  it.each([
    ['phosphor-status', status],
    ['phosphor-linhas', linhas],
  ] as const)('%s compiles to the shipped bytes, validates and parses back', (name, p) => {
    const { bytes, warnings } = compile(p.project, p.assets, p.skeleton);
    expect(sha(bytes)).toBe(SHIPPED[name]);
    expect(warnings).toEqual([]);
    expect(validate(bytes).filter((i) => i.severity === 'error')).toEqual([]);
    const face = parse(bytes);
    expect(same(serialize(face), bytes)).toBe(true);
    expect(styles(face)).toHaveLength(1);
    expect(styles(face)[0]!.widgets).toHaveLength(p.project.style.length);
    expect(aod(face)!.widgets).toHaveLength(4);
  });

  const refuses: [string, (p: Project) => void, RegExp][] = [
    [
      'a reused Sprite with another image count',
      (p) =>
        Object.assign(p.style[1]!, {
          images: p.style[2]!.kind === 'digit' ? p.style[2]!.images : [],
        }),
      /keeps its image count/,
    ],
    [
      'reusing a Pair as an image',
      (p) => Object.assign(p.style[5]!, { kind: 'image', image: 'bg.png' }),
      /is Pair, not a image/,
    ],
    ['dropping an AOD widget', (p) => p.aod.pop(), /every skeleton AOD widget/],
    [
      'a font size the skeleton does not bind',
      (p) => Object.assign(p.style[5]!, { font: { selector: 3, size: 20 } }),
      /binds no font selector 3 size 20/,
    ],
    ['a missing asset', (p) => Object.assign(p.style[0]!, { image: 'nope.png' }), /nope\.png/],
  ];
  it.each(refuses)('refuses %s', (_, edit, message) => {
    const p = clone(status.project);
    edit(p);
    expect(() => compile(p, status.assets, status.skeleton)).toThrow(message);
  });

  it('throws CompileError with every schema problem', () => {
    const p = clone(status.project);
    p.faceId = 1;
    p.name = '';
    const thrown = (() => {
      try {
        compile(p, status.assets, status.skeleton);
      } catch (err) {
        return err;
      }
      return undefined;
    })();
    expect(thrown).toBeInstanceOf(CompileError);
    expect(thrown).toHaveProperty('problems', [
      '$.name: must be a non-empty string',
      '$.faceId: must be an integer in 201–250 (custom range, §11)',
    ]);
  });
});

/** compile(decompile(x)) must equal x reduced to one style and renumbered. */
function roundTrip(bytes: Uint8Array) {
  const { project, assets } = decompile(bytes, { skeleton: 'skeleton.bin' });
  const out = compile(project, (path) => assets.get(path)!, bytes);
  const ref = parse(bytes);
  keepStyles(ref, 1);
  setFaceId(ref, project.faceId);
  return { project, same: same(out.bytes, serialize(ref)) };
}

describe('decompile → compile', () => {
  it.each([
    ['phosphor-status', status],
    ['phosphor-linhas', linhas],
  ] as const)('%s round-trips byte-identically', (_, p) => {
    const bytes = compile(p.project, p.assets, p.skeleton).bytes;
    const r = roundTrip(bytes);
    expect(r.same).toBe(true);
    expect(r.project.faceId).toBe(p.project.faceId);
    expect(r.project.style.map((e) => e.kind)).toEqual(p.project.style.map((e) => e.kind));
  });

  const sample = [1, 3, 13, 46, 69, 96, 106, 107].filter((id) => existsSync(stockPath(id)));
  it('has stock faces to sample (run `bun run fetch-stock`)', () => {
    expect(sample.length).toBeGreaterThan(0);
  });
  it.each(sample)('stock %i round-trips byte-identically', (id) => {
    const r = roundTrip(new Uint8Array(readFileSync(stockPath(id))));
    expect(r.same).toBe(true);
    expect(validateProject(r.project)).toEqual([]);
  });
});

const fullPanel = (p: Project, n: number) => {
  for (let i = 0; i < n; i++)
    p.style.splice(-1, 0, { kind: 'image', id: `big${i}`, x: 0, y: 0, image: 'bg.png' });
};

describe('safety', () => {
  it('refuses picture memory over 800 KiB unless allowBigMemory', () => {
    const p = clone(status.project);
    fullPanel(p, 3); // 3 × 205,888 B on top of PHOSPHOR's 332,860
    expect(() => compile(p, status.assets, status.skeleton)).toThrow(/picture_memory/);
    const r = compile(p, status.assets, status.skeleton, { allowBigMemory: true });
    expect(r.warnings.join()).toMatch(/picture_memory/);
  });

  it('refuses a reused vendor Rule moved across the panel edge, keeps an unchanged one', () => {
    const bytes = new Uint8Array(readFileSync(stockPath(66)));
    const { project, assets } = decompile(bytes, { skeleton: 'skeleton.bin' });
    const load = (path: string) => assets.get(path)!;
    expect(() => compile(project, load, bytes)).not.toThrow(); // 00066 ships edge-crossing diagonals
    const rule = project.style.find((e) => e.kind === 'rule')!;
    Object.assign(rule, { y2: (rule.kind === 'rule' ? rule.y2 : 0) + 1 });
    expect(() => compile(project, load, bytes)).toThrow(/boot loop/);
  });

  it('decompile of a face without an AOD throws a FormatError', () => {
    const face = parse(new Uint8Array(readFileSync(stockPath(69))));
    face.entries = face.entries.filter((e) => !e.path.endsWith('aod.bin'));
    expect(() => decompile(serialize(face), { skeleton: 69 })).toThrow(/no aod\.bin/);
  });

  it('rejects skeleton and asset paths outside the project', () => {
    const dir = join(tmp, 'escape');
    cpSync(join(PROJECTS, 'phosphor-status'), dir, { recursive: true });
    const write = (p: Project) => writeFileSync(join(dir, 'face.json'), JSON.stringify(p));
    write({ ...clone(status.project), skeleton: '../skeleton.bin' });
    expect(() => loadProject(dir)).toThrow(/inside/);
    const p = clone(status.project);
    Object.assign(p.style[0]!, { image: '../face.json' });
    write(p);
    const loaded = loadProject(dir);
    expect(() => loaded.assets('../face.json')).toThrow(/inside/);
  });
});

/** A PNG whose IHDR says w×h with `raw` as its inflated pixel data. */
const png = (w: number, h: number, raw: Uint8Array) => {
  const b = Buffer.from(encodePng({ width: 1, height: 1, data: new Uint8ClampedArray(4) }));
  const ihdr = b.indexOf('IHDR') + 4;
  b.writeUInt32BE(w, ihdr);
  b.writeUInt32BE(h, ihdr + 4);
  const idat = b.indexOf('IDAT');
  const z = deflateSync(raw);
  const head = b.subarray(0, idat - 4);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(z.length);
  return Buffer.concat([
    head,
    len,
    Buffer.from('IDAT'),
    z,
    Buffer.alloc(4),
    b.subarray(b.indexOf('IEND') - 4),
  ]);
};

describe('PNG decoder', () => {
  const ok = encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(200) });

  it('round-trips a small image', () => {
    expect(decodePng(ok).data[0]).toBe(200);
  });
  it('rejects truncated pixel data', () => {
    expect(() => decodePng(png(4, 4, new Uint8Array(10)))).toThrow(/needs 68/);
  });
  it('rejects images larger than the panel', () => {
    expect(() => decodePng(png(5000, 5000, new Uint8Array(1)))).toThrow(/at most 256×402/);
  });
  it('stops inflating a zlib bomb', () => {
    expect(() => decodePng(png(2, 2, new Uint8Array(50_000_000)))).toThrow(
      /Cannot create a Buffer|larger than|maxOutputLength|needs/
    );
  });
});

describe('zip', () => {
  it('computes the same CRC-32 as zlib', () => {
    const data = new TextEncoder().encode('fit3 studio ✓');
    expect(crc32(data)).toBe(zlibCrc32(data));
  });
});

const fit3 = (...args: string[]) => {
  const r = spawnSync('bun', [join(ROOT, 'scripts/fit3.ts'), ...args], {
    encoding: 'utf8',
    cwd: ROOT,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
};

describe('CLI (bun fit3)', () => {
  it('builds a project to the shipped bytes', () => {
    const out = join(tmp, 'status.bin');
    const r = fit3('build', join(PROJECTS, 'phosphor-status'), '-o', out, '--json');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, faceId: 201, warnings: [] });
    expect(sha(readFileSync(out))).toBe(SHIPPED['phosphor-status']);
  });

  it('validates a project and a .bin', () => {
    expect(fit3('validate', join(PROJECTS, 'phosphor-linhas')).status).toBe(0);
    expect(fit3('validate', stockPath(69)).status).toBe(0);
  });

  it('exports a FitFace zip', () => {
    const out = join(tmp, 'linhas.zip');
    expect(fit3('export', join(PROJECTS, 'phosphor-linhas'), '--zip', '-o', out).status).toBe(0);
    const zip = readFileSync(out);
    expect(zip.includes('assets/SM-R390_00202_256x402.bin')).toBe(true);
    expect(zip.includes('fitface/project.json')).toBe(true);
  });

  it('starts a project from stock 69, then builds it', () => {
    const dir = join(tmp, 'new');
    const made = fit3('new', dir, '--json');
    expect(made.status).toBe(0);
    expect(JSON.parse(made.out)).toMatchObject({ faceId: 201, skeleton: 69 });
    expect(fit3('build', dir).status).toBe(0);
  });

  it('decompiles a custom face onto itself as skeleton', () => {
    const bin = join(tmp, 'status.bin');
    const dir = join(tmp, 'decompiled');
    expect(fit3('decompile', bin, dir).status).toBe(0);
    expect(existsSync(join(dir, 'skeleton.bin'))).toBe(true);
    const out = join(tmp, 'again.bin');
    expect(fit3('build', dir, '-o', out).status).toBe(0);
    expect(sha(readFileSync(out))).toBe(SHIPPED['phosphor-status']);
  });

  it('leaves no folder behind when decompile fails', () => {
    const dir = join(tmp, 'failed');
    expect(fit3('decompile', join(PROJECTS, 'phosphor-status/face.json'), dir).status).toBe(1);
    expect(existsSync(dir)).toBe(false);
  });

  it('reports errors as JSON and usage with exit 2', () => {
    const r = fit3('build', join(tmp, 'nowhere'), '--json');
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out).ok).toBe(false);
    expect(fit3('frobnicate').status).toBe(2);
  });
});
