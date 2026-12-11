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
  errorMessage,
  parse,
  pictureMemory,
  PICTURE_MEMORY_WARN_BYTES,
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
import { encodePng, loadProject, saveProject, stockPath } from '../packages/project/node/index.ts';
import { ARCHIVE } from '../packages/project/node/stock.ts';
import {
  blankFace,
  compile,
  CompileError,
  ProjectError,
  decompile,
  fitfaceZip,
} from '../packages/project/src/index.ts';
import { asFontPack, render, type FontPack } from '../packages/render/src/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const EMU = join(ROOT, 'tools/emu/emu-render');

const HELP = `fit3 <command> [options]   (add --json for machine-readable output)

  new <dir> [--from <stock-id|bin>] [--id 201] [--name NAME] [--blank]
                       start a project; default --from 69 (stock "Bold digital", proven skeleton).
                       The source's thumbnail is left out, so build renders one from the face.
                       --blank keeps only a black background and the AOD
  decompile <bin> <dir> [--id N] [--name NAME]
                       .bin → face.json + assets/ (every widget reused; stock ids keep their corpus skeleton)
  build <dir> [-o out.bin] [--allow-big-memory] [--no-optimize]
                       compile; default <dir>/dist/<faceId>.bin. Picture memory over 800 KiB
                       per style/AOD is refused unless --allow-big-memory (also for validate/export/emu).
                       --no-optimize skips the lossless picture squeeze, as the PHOSPHOR builds shipped
  validate <dir|bin>             schema + compile checks for a project, §10–§12 checks for a .bin
  export <dir> --zip|--bin [-o path]   FitFace import ZIP or the bare .bin
  render <dir|bin> -o out.png [--time HH:MM --date YYYY-MM-DD --hr N --steps N --battery N --aod --anim-frame N]
                       render with @fit3/render and the ROM fonts (instant; what the app shows).
                       Defaults: 10:08 on 2023-12-28 (a Thursday), hr 89, steps 3457, battery 75
  emu <dir|bin> -o out.png [same flags as render]
                       render with the watch firmware (tools/emu, ~10 s): the ground truth

Exit status: 0 ok, 1 the face or project has errors, 2 bad usage.`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: {
    json: { type: 'boolean' },
    out: { type: 'string', short: 'o' },
    from: { type: 'string' },
    id: { type: 'string' },
    name: { type: 'string' },
    blank: { type: 'boolean' },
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
    optimize: { type: 'boolean' },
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

const SCENE_FLAGS = ['time', 'date', 'hr', 'steps', 'battery', 'anim-frame'] as const;

/** `--name N` as `{ [key]: N }`, nothing when absent; a non-number is a usage error. */
function numberFlag(name: 'hr' | 'steps' | 'battery' | 'anim-frame', key: string = name) {
  const text = opt[name];
  if (text === undefined) return {};
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Usage(`--${name} must be a number, got ${text}`);
  return { [key]: value };
}

/**
 * A scene flag as emu-render takes it. Its `--anim-frame` counts timer rounds, and the first round
 * only starts the animation, so frame K is K + 1 rounds.
 */
const emuFlag = (name: (typeof SCENE_FLAGS)[number], value: string) =>
  name === 'anim-frame' ? String(Number(value) + 1) : value;

const kib = (bytes: number) => `${Math.round(bytes / 1024)} KiB`;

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

const FONTPACK_PATH = join(ROOT, 'packages/render/data/fontpack.json');
const COMMANDS_WITHOUT_RENDERING = new Set([undefined, 'help', 'new', 'decompile']);

/** The ROM fonts, downloaded from the fit3-archive mirror the first time; without them text renders approximately. */
async function romFontPack(): Promise<FontPack | undefined> {
  if (existsSync(FONTPACK_PATH)) return asFontPack(JSON.parse(readFileSync(FONTPACK_PATH, 'utf8')));
  const res = await fetch(`${ARCHIVE}/fonts/fontpack.json`).catch(() => undefined);
  if (!res?.ok) {
    console.error('warning: no ROM font pack; text renders approximately');
    return undefined;
  }
  const text = await res.text();
  const pack = asFontPack(JSON.parse(text));
  mkdirSync(dirname(FONTPACK_PATH), { recursive: true });
  writeFileSync(FONTPACK_PATH, text);
  return pack;
}

const fonts = COMMANDS_WITHOUT_RENDERING.has(cmd) ? undefined : await romFontPack();
const withFonts = fonts ? { fonts } : {};

const fallbackThumbnail = (face: Face): RgbaImage => toImage(render(face, withFonts).rgba);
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
      renderPreview: fallbackThumbnail,
      allowBigMemory: opt['allow-big-memory'] === true,
      optimize: opt.optimize !== false,
    }),
  };
}

/** A project folder or a .bin: the .bin's bytes, building the project if needed. */
function binOf(target: string): Uint8Array {
  return target.endsWith('.bin') ? new Uint8Array(readFileSync(target)) : build(target).bytes;
}

/**
 * `.bin` → `dir`. A stock face keeps its corpus skeleton; anything else is copied in as its own
 * skeleton. Nothing is written until decompile succeeds, so a bad `.bin` leaves no half-made folder.
 */
function cmdDecompile(
  bin: string,
  dir: string,
  {
    stockId,
    withoutPreview = false,
    blank = false,
  }: { stockId?: number; withoutPreview?: boolean; blank?: boolean } = {}
) {
  if (existsSync(join(dir, 'face.json')))
    throw new Usage(`${dir}/face.json exists; pick an empty folder`);
  const bytes = new Uint8Array(readFileSync(bin));
  const id = stockId ?? Number(setting(parse(bytes))?.faceId);
  const stock = existsSync(stockPath(id)) && Buffer.from(readFileSync(stockPath(id))).equals(bytes);
  const whole = decompile(bytes, {
    skeleton: stock ? id : 'skeleton.bin',
    ...(opt.id ? { faceId: Number(opt.id) } : {}),
    ...(opt.name ? { name: opt.name } : {}),
  });
  const decompiled = blank ? blankFace(whole) : whole;
  const { preview, ...withoutThumbnail } = decompiled.project;
  const project = withoutPreview ? withoutThumbnail : decompiled.project;
  const assets = decompiled.assets;
  if (withoutPreview && preview) assets.delete(preview);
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
      const stockId = /^\d+$/.test(from) ? Number(from) : undefined;
      const bin = stockId === undefined ? from : stockPath(stockId);
      if (stockId !== undefined && !existsSync(bin))
        throw new Error(`${bin} not found (run \`bun run fetch-stock\`)`);
      cmdDecompile(bin, dir, { stockId, withoutPreview: true, blank: opt.blank });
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
      const r = build(target);
      const s = summary(r.face, r.bytes);
      report(
        { ok: true, errors: [], warnings: r.warnings, ...s },
        [
          `${target}: ok (${r.bytes.length} bytes)`,
          `picture memory: style ${kib(s.style.pictureMemory)}, AOD ${kib(s.aod.pictureMemory)} (limit ${kib(PICTURE_MEMORY_WARN_BYTES)} each)`,
          ...r.warnings.map((w) => `warning: ${w}`),
        ].join('\n')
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
    case 'render': {
      const target = need(args[0], '<dir|bin>');
      const out = need(opt.out, '-o out.png');
      const { rgba } = render(parse(binOf(target)), {
        ...withFonts,
        ...(opt.time ? { time: opt.time } : {}),
        ...(opt.date ? { date: opt.date } : {}),
        ...numberFlag('anim-frame', 'animFrame'),
        aod: opt.aod === true,
        values: { ...numberFlag('hr'), ...numberFlag('steps'), ...numberFlag('battery') },
      });
      writeFileSync(out, encodePng(toImage(rgba)));
      report({ ok: true, out, exactFonts: fonts !== undefined }, out);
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
        const flags = SCENE_FLAGS.flatMap((k) => (opt[k] ? [`--${k}`, emuFlag(k, opt[k])] : []));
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
        : [errorMessage(err)];
  if (opt.json) console.log(JSON.stringify({ ok: false, errors }, null, 2));
  else
    console.error([...errors.map((e) => `error: ${e}`), ...(usage ? ['', HELP] : [])].join('\n'));
  process.exitCode = usage ? 2 : 1;
}
