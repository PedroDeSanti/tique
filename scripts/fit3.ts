// fit3: the face-project CLI for humans and agents. `bun fit3 help` lists the commands.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  aod,
  parse,
  pictureMemory,
  setting,
  styles,
  validate,
  WidgetType,
  type Face,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type RgbaImage,
  type StyleEntry,
} from '../packages/format/src/index.ts';
import { loadProject, saveProject, stockPath } from '../packages/project/node/index.ts';
import {
  compile,
  CompileError,
  ProjectError,
  decompile,
  fitfaceZip,
  validateProject,
} from '../packages/project/src/index.ts';
import { render, type FontPack } from '../packages/render/src/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const EMU = join(ROOT, 'tools/emu/emu-render');

const HELP = `fit3 <command> [options]   (add --json for machine-readable output)

  new <dir> [--from <stock-id|bin>] [--id 201] [--name NAME]
                       start a project; default --from 69 (stock "Bold digital", proven skeleton)
  decompile <bin> <dir> [--id N] [--name NAME]
                       .bin → face.json + assets/ (every widget reused; stock ids keep their corpus skeleton)
  build <dir> [-o out.bin] [--allow-big-memory]
                       compile; default <dir>/dist/<faceId>.bin. Picture memory over 800 KiB
                       per style/AOD is refused unless --allow-big-memory (also for validate/export/emu)
  validate <dir|bin>             schema + compile checks for a project, §10–§12 checks for a .bin
  export <dir> --zip|--bin [-o path]   FitFace import ZIP or the bare .bin
  emu <dir|bin> -o out.png [--time 10:08 --date 2026-12-09 --hr 72 --steps 4321 --battery 69 --aod --anim-frame N]
                       render with the watch firmware (tools/emu, ~10 s)

Exit status: 0 ok, 1 the face or project has errors, 2 bad usage.`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: 'boolean' },
    out: { type: 'string', short: 'o' },
    from: { type: 'string' },
    id: { type: 'string' },
    name: { type: 'string' },
    zip: { type: 'boolean' },
    bin: { type: 'boolean' },
    time: { type: 'string' },
    date: { type: 'string' },
    hr: { type: 'string' },
    steps: { type: 'string' },
    battery: { type: 'string' },
    aod: { type: 'boolean' },
    'anim-frame': { type: 'string' },
    'allow-big-memory': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [cmd, ...args] = positionals;

class Usage extends Error {}
const need = (v: string | undefined, what: string): string => {
  if (!v) throw new Usage(`missing ${what}`);
  return v;
};
const report = (json: object, text: string) =>
  console.log(opt.json ? JSON.stringify(json, null, 2) : text);

const describe = (s: StyleEntry) =>
  s.widgets
    .map((w) => `${WidgetType[w.type]}(${w.source})${'frames' in w ? `×${w.frames.length}` : ''}`)
    .join(' ');

const summary = (face: Face, bytes: Uint8Array) => {
  const [s0, a] = [styles(face)[0]!, aod(face)!];
  return {
    bytes: bytes.length,
    faceId: Number(setting(face)?.faceId),
    style: {
      widgets: s0.widgets.length,
      images: s0.images.length,
      pictureMemory: pictureMemory(s0),
      table: describe(s0),
    },
    aod: {
      widgets: a.widgets.length,
      images: a.images.length,
      pictureMemory: pictureMemory(a),
      table: describe(a),
    },
  };
};

/** The picker thumbnail when the project has none: @fit3/render at 10:08, with the local font pack if extracted. */
const FONTPACK = join(ROOT, 'packages/render/data/fontpack.json');
const renderPreview = (face: Face): RgbaImage => {
  if (!existsSync(FONTPACK)) return toImage(render(face).rgba);
  const fonts: FontPack = JSON.parse(readFileSync(FONTPACK, 'utf8'));
  return toImage(render(face, { fonts }).rgba);
};
const toImage = (data: Uint8ClampedArray): RgbaImage => ({
  width: PANEL_WIDTH,
  height: PANEL_HEIGHT,
  data,
});

function build(dir: string) {
  const p = loadProject(dir);
  return {
    ...p,
    ...compile(p.project, p.assets, p.skeleton, {
      renderPreview,
      allowBigMemory: opt['allow-big-memory'] === true,
    }),
  };
}

/** A project folder or a .bin: the .bin's bytes, building the project if needed. */
function binOf(target: string): Uint8Array {
  return target.endsWith('.bin') ? new Uint8Array(readFileSync(target)) : build(target).bytes;
}

function cmdDecompile(bin: string, dir: string, stockId?: number) {
  if (existsSync(join(dir, 'face.json')))
    throw new Usage(`${dir}/face.json exists; pick an empty folder`);
  const bytes = new Uint8Array(readFileSync(bin));
  const id = stockId ?? Number(setting(parse(bytes))?.faceId);
  // A stock face keeps its corpus skeleton; anything else is copied in as its own skeleton.
  const stock = existsSync(stockPath(id)) && Buffer.from(readFileSync(stockPath(id))).equals(bytes);
  const { project, assets } = decompile(bytes, {
    skeleton: stock ? id : 'skeleton.bin',
    ...(opt.id ? { faceId: Number(opt.id) } : {}),
    ...(opt.name ? { name: opt.name } : {}),
  });
  // Write only once decompile has succeeded, so a bad .bin leaves no half-made folder.
  saveProject(dir, project, assets);
  if (!stock) copyFileSync(bin, join(dir, 'skeleton.bin'));
  const kinds: Record<string, number> = {};
  for (const e of [...project.style, ...project.aod]) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  report(
    {
      dir,
      faceId: project.faceId,
      skeleton: project.skeleton,
      elements: kinds,
      assets: assets.size,
    },
    `${dir}: face ${project.faceId} on skeleton ${project.skeleton}; ${project.style.length} style + ${project.aod.length} AOD elements (${Object.entries(
      kinds
    )
      .map(([k, n]) => `${n} ${k}`)
      .join(', ')}), ${assets.size} assets`
  );
}

function run(): number {
  if (!cmd || opt.help || cmd === 'help') {
    console.log(HELP);
    return cmd ? 0 : 2;
  }
  switch (cmd) {
    case 'new': {
      const dir = need(args[0], '<dir>');
      const from = opt.from ?? '69';
      if (/^\d+$/.test(from)) {
        const p = stockPath(Number(from));
        if (!existsSync(p)) throw new Error(`${p} not found (run \`bun run fetch-stock\`)`);
        cmdDecompile(p, dir, Number(from));
      } else cmdDecompile(from, dir);
      return 0;
    }
    case 'decompile':
      cmdDecompile(need(args[0], '<bin>'), need(args[1], '<dir>'));
      return 0;
    case 'build': {
      const dir = need(args[0], '<dir>');
      const r = build(dir);
      const out = opt.out ?? join(dir, 'dist', `${r.project.faceId}.bin`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, r.bytes);
      const s = summary(r.face, r.bytes);
      report(
        { ok: true, out, ...s, warnings: r.warnings },
        [
          `${out}  ${s.bytes} bytes  (face ${s.faceId}, "${r.project.name}")`,
          `  style [${s.style.widgets} widgets, ${s.style.images} images, picture memory ${s.style.pictureMemory}]: ${s.style.table}`,
          `  aod   [${s.aod.widgets} widgets, ${s.aod.images} images, picture memory ${s.aod.pictureMemory}]: ${s.aod.table}`,
          '  checks: validate, byte-identical round trip, structure vs skeleton: ok',
          ...r.warnings.map((w) => `  warning: ${w}`),
        ].join('\n')
      );
      return 0;
    }
    case 'validate': {
      const target = need(args[0], '<dir|bin>');
      if (target.endsWith('.bin')) {
        const issues = validate(new Uint8Array(readFileSync(target)));
        const errors = issues.filter((i) => i.severity === 'error').length;
        report(
          { ok: !errors, issues },
          issues.length
            ? issues.map((i) => `${i.severity}: ${i.code} ${i.message}`).join('\n')
            : `${target}: ok`
        );
        return errors ? 1 : 0;
      }
      const file = join(target, 'face.json');
      const schema = existsSync(file)
        ? validateProject(JSON.parse(readFileSync(file, 'utf8')))
        : [{ path: '$', message: `${file} not found` }];
      if (schema.length) {
        report(
          { ok: false, errors: schema.map((i) => `${i.path}: ${i.message}`), warnings: [] },
          schema.map((i) => `error: ${i.path}: ${i.message}`).join('\n')
        );
        return 1;
      }
      const r = build(target);
      report(
        { ok: true, errors: [], warnings: r.warnings },
        [`${target}: ok (${r.bytes.length} bytes)`, ...r.warnings.map((w) => `warning: ${w}`)].join(
          '\n'
        )
      );
      return 0;
    }
    case 'export': {
      const dir = need(args[0], '<dir>');
      if (opt.zip === opt.bin) throw new Usage('pass exactly one of --zip or --bin');
      const r = build(dir);
      const five = String(r.project.faceId).padStart(5, '0');
      const out =
        opt.out ??
        join(
          dir,
          'dist',
          opt.zip ? `${basename(resolve(dir))}.zip` : `SM-R390_${five}_256x402.bin`
        );
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(
        out,
        opt.zip ? fitfaceZip(r.bytes, r.project.faceId, r.project.name, 'scripts/fit3.ts') : r.bytes
      );
      report(
        { ok: true, out, warnings: r.warnings },
        `${out}${r.warnings.map((w) => `\n  warning: ${w}`).join('')}`
      );
      return 0;
    }
    case 'emu': {
      const target = need(args[0], '<dir|bin>');
      const out = need(opt.out, '-o out.png');
      if (!existsSync(join(ROOT, 'tools/emu/.venv')))
        throw new Error('tools/emu is not set up: run tools/emu/setup.sh');
      const tmp = mkdtempSync(join(tmpdir(), 'fit3-emu-'));
      try {
        const bin = target.endsWith('.bin') ? target : join(tmp, 'face.bin');
        if (bin !== target) writeFileSync(bin, binOf(target));
        const flags = (['time', 'date', 'hr', 'steps', 'battery', 'anim-frame'] as const).flatMap(
          (k) => (opt[k] ? [`--${k}`, opt[k]] : [])
        );
        const r = spawnSync(EMU, [bin, ...flags, ...(opt.aod ? ['--aod'] : []), '-o', out], {
          encoding: 'utf8',
        });
        if (r.status !== 0) throw new Error(`emu-render failed (${r.status}):\n${r.stderr}`);
        const notes = r.stderr.trim();
        report({ ok: true, out, emulator: notes }, `${out}${notes ? `\n${notes}` : ''}`);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      return 0;
    }
    default:
      throw new Usage(`unknown command ${cmd}`);
  }
}

try {
  process.exitCode = run();
} catch (err) {
  const usage = err instanceof Usage;
  const errors =
    err instanceof CompileError
      ? err.problems
      : err instanceof ProjectError
        ? err.issues.map((i) => `${i.path}: ${i.message}`)
        : [err instanceof Error ? err.message : String(err)];
  if (opt.json) console.log(JSON.stringify({ ok: false, errors }, null, 2));
  else
    console.error([...errors.map((e) => `error: ${e}`), ...(usage ? ['', HELP] : [])].join('\n'));
  process.exitCode = usage ? 2 : 1;
}
