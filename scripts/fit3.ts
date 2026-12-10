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
  compile,
  CompileError,
  ProjectError,
  decompile,
  fitfaceZip,
} from '../packages/project/src/index.ts';
import { render, type FontPack } from '../packages/render/src/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const EMU = join(ROOT, 'tools/emu/emu-render');

const HELP = `fit3 <command> [options]   (add --json for machine-readable output)

  new <dir> [--from <stock-id|bin>] [--id 201] [--name NAME]
                       start a project; default --from 69 (stock "Bold digital", proven skeleton).
                       The stock thumbnail is left out, so build renders one from the face
  decompile <bin> <dir> [--id N] [--name NAME]
                       .bin → face.json + assets/ (every widget reused; stock ids keep their corpus skeleton)
  build <dir> [-o out.bin] [--allow-big-memory]
                       compile; default <dir>/dist/<faceId>.bin. Picture memory over 800 KiB
                       per style/AOD is refused unless --allow-big-memory (also for validate/export/emu)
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

/** The ROM font pack: extracted locally, or downloaded once from the fit3-archive mirror. */
const FONTPACK = join(ROOT, 'packages/render/data/fontpack.json');

/** Fetch the font pack into FONTPACK when it is missing; without it, text renders as block letters. */
async function downloadFontPack(): Promise<void> {
  if (existsSync(FONTPACK)) return;
  const res = await fetch(`${ARCHIVE}/fonts/fontpack.json`).catch(() => undefined);
  if (!res?.ok) return console.error('warning: no ROM font pack; text renders approximately');
  mkdirSync(dirname(FONTPACK), { recursive: true });
  writeFileSync(FONTPACK, new Uint8Array(await res.arrayBuffer()));
}

const localFontPack = (): FontPack | undefined =>
  existsSync(FONTPACK) ? JSON.parse(readFileSync(FONTPACK, 'utf8')) : undefined;

/** The picker thumbnail when the project has none: @fit3/render at 10:08. */
const renderPreview = (face: Face): RgbaImage => {
  const fonts = localFontPack();
  return toImage(render(face, fonts ? { fonts } : {}).rgba);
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

/**
 * `.bin` → `dir`. A stock face keeps its corpus skeleton; anything else is copied in as its own
 * skeleton. Nothing is written until decompile succeeds, so a bad `.bin` leaves no half-made folder.
 */
function cmdDecompile(bin: string, dir: string, stockId?: number, startingFresh = false) {
  if (existsSync(join(dir, 'face.json')))
    throw new Usage(`${dir}/face.json exists; pick an empty folder`);
  const bytes = new Uint8Array(readFileSync(bin));
  const id = stockId ?? Number(setting(parse(bytes))?.faceId);
  const stock = existsSync(stockPath(id)) && Buffer.from(readFileSync(stockPath(id))).equals(bytes);
  const { project, assets } = decompile(bytes, {
    skeleton: stock ? id : 'skeleton.bin',
    ...(opt.id ? { faceId: Number(opt.id) } : {}),
    ...(opt.name ? { name: opt.name } : {}),
  });
  if (startingFresh && project.preview) {
    assets.delete(project.preview);
    delete project.preview;
  }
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
        cmdDecompile(p, dir, Number(from), true);
      } else cmdDecompile(from, dir, undefined, true);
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
      const { style, aod: always } = summary(r.face, r.bytes);
      report(
        { ok: true, errors: [], warnings: r.warnings, ...summary(r.face, r.bytes) },
        [
          `${target}: ok (${r.bytes.length} bytes)`,
          `picture memory: style ${kib(style.pictureMemory)}, AOD ${kib(always.pictureMemory)} (limit 800 KiB each)`,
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
      const fonts = localFontPack();
      const { rgba } = render(parse(binOf(target)), {
        ...(fonts ? { fonts } : {}),
        ...(opt.time ? { time: opt.time } : {}),
        ...(opt.date ? { date: opt.date } : {}),
        ...(opt['anim-frame'] ? { animFrame: Number(opt['anim-frame']) } : {}),
        aod: opt.aod === true,
        values: {
          ...(opt.hr ? { hr: Number(opt.hr) } : {}),
          ...(opt.steps ? { steps: Number(opt.steps) } : {}),
          ...(opt.battery ? { battery: Number(opt.battery) } : {}),
        },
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
  if (cmd === 'render' || cmd === 'build' || cmd === 'export') await downloadFontPack();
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
