// Captures the watch's own Roboto Medium 16 digits (font_2.bin, as the steps Pair draws them) from the
// firmware emulator into out/rom16_digits.png, so the battery Sprite's digits match HR and steps exactly:
// same height, baseline, weight and colour. Digit d is the 9 px cell at x = 9d (the font's advance),
// 21 px tall from the Pair box top; alpha is recovered against the bg raster the text was drawn on.
// Usage: bun faces/phosphor/rom-digits.ts   (ran on v2.1, git cfbd28f, whose steps Pair is green on the
// tube glow; v2.2 draws it dark on the statusline, so rerun it only against a v2.1 build)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeRaster, parse, styles, WidgetType } from '../../packages/format/src/index.ts';
import { decodePng, encodePng } from '../lib/png.ts';
import { blank } from '../lib/render.ts';

const HERE = import.meta.dirname;
const ADVANCE = 9; // Roboto 16 digits are tabular: 9 px apart in the emulator render
const HEIGHT = 21; // the Pair box height build.ts uses
const bin = join(HERE, 'dist/PHOSPHOR-bitmap.bin');
const style = styles(parse(readFileSync(bin)))[0]!;
const steps = style.widgets.find((w) => w.type === WidgetType.Pair && w.source === 29);
if (steps?.type !== WidgetType.Pair) throw new Error('no steps Pair');
const bg = decodeRaster(style.images[0]!);

const tmp = mkdtempSync(join(tmpdir(), 'rom-digits-'));
const shot = (n: number) => {
  const out = join(tmp, `${n}.png`);
  execFileSync(join(HERE, '../../tools/emu/emu-render'), [bin, '--steps', String(n), '-o', out]);
  return decodePng(readFileSync(out));
};
const out = blank(ADVANCE * 10, HEIGHT);
out.data.fill(0);
for (const n of [12345, 67890]) {
  const img = shot(n);
  String(n)
    .split('')
    .forEach((ch, i) => {
      for (let y = 0; y < HEIGHT; y++)
        for (let x = 0; x < ADVANCE; x++) {
          const sx = steps.x + i * ADVANCE + x;
          const sy = steps.y + y;
          const g = img.data[(sy * img.width + sx) * 4 + 1]!;
          const under = bg.data[(sy * bg.width + sx) * 4 + 1]!;
          const a = Math.max(0, Math.min(1, (g - under) / (255 - under)));
          out.data.set(
            [0x46, 0xff, 0x7a, Math.round(a * 255)],
            (y * out.width + Number(ch) * ADVANCE + x) * 4
          );
        }
    });
}
rmSync(tmp, { recursive: true, force: true });
writeFileSync(join(HERE, 'out/rom16_digits.png'), encodePng(out));
console.log('wrote out/rom16_digits.png from the emulator at', steps.x, steps.y);
