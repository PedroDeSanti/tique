/**
 * Screenshots of the running dev server (`bun run dev`) in headless Chromium: PHOSPHOR STATUS with
 * its animation playing, and a stock face. Playwright cannot drive the folder picker, so
 * `showDirectoryPicker` is replaced by one that copies the project into the origin-private file
 * system (fetched through Vite's `/@fs/`) and returns that real directory handle.
 *
 * Usage: bun scripts/screenshots.ts <out dir> [base URL] [stock id]
 */

import { mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium } from 'playwright';

const out = resolve(process.argv[2] ?? 'screenshots');
const base = process.argv[3] ?? 'http://localhost:5317/';
const stock = process.argv[4] ?? '69';
const project = resolve(import.meta.dirname, '../../../projects/phosphor-status');
const files = readdirSync(project, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(project.length + 1));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.addInitScript(
  ({ dir, paths }) => {
    const picker = async () => {
      const root = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle('phosphor-status', { create: true });
      await Promise.all(
        paths.map(async (path) => {
          const parts = path.split('/');
          let d = root;
          for (const part of parts.slice(0, -1))
            d = await d.getDirectoryHandle(part, { create: true });
          const w = await (
            await d.getFileHandle(parts.at(-1) ?? '', { create: true })
          ).createWritable();
          await w.write(await (await fetch(`/@fs${dir}/${path}`)).arrayBuffer());
          await w.close();
        })
      );
      return root;
    };
    Object.assign(window, { showDirectoryPicker: picker });
  },
  { dir: project, paths: files }
);
await page.goto(base);
await page.getByRole('button', { name: 'Open folder' }).first().click();
await page.waitForSelector('[data-testid="panel"]', { timeout: 60_000 });
await page.waitForTimeout(1500);
await page.hover('[data-testid="panel"]', { position: { x: 300, y: 300 } });
await page.screenshot({ path: join(out, 'phosphor-status.png') });
await page.keyboard.press('3');
await page.hover('[aria-label="Layers"] li:nth-child(1)');
await page.waitForTimeout(400);
await page.screenshot({ path: join(out, 'phosphor-status-3x.png') });

await page.keyboard.press('2');
await page.getByRole('button', { name: 'Open stock face' }).click();
await page.getByLabel('Stock face id or name').fill(stock);
await page.keyboard.press('Enter');
await page.waitForFunction(
  (id) =>
    document.querySelector('[data-testid="title"]')?.textContent?.startsWith(id.padStart(5, '0')),
  stock
);
await page.mouse.move(10, 990);
await page.waitForTimeout(500);
await page.screenshot({ path: join(out, `stock-${stock}.png`) });
await browser.close();
console.log(`screenshots in ${out}`);
