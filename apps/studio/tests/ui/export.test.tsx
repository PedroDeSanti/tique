import { parse } from '@fit3/format';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { EXPORTS, exportFolder, type Export } from '@/lib/export';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { openPhosphor } from './phosphor';

/** The export recompiles the project, which takes seconds on a slow CI runner. */
const EXPORT_RECOMPILE_MS = 15_000;

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

const holds = (bytes: Uint8Array, text: string) => new TextDecoder().decode(bytes).includes(text);

function exportAs(kind: Export['kind']): Export {
  const how = EXPORTS.find((e) => e.kind === kind);
  if (!how) throw new Error(`no ${kind} export`);
  return how;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('exporting a project', () => {
  test('packs the face the folder compiles to as a bare .bin and as a FitFace ZIP', async () => {
    await render(<App />);
    const folder = await openPhosphor('phosphor-export');

    const bin = await exportFolder(folder, exportAs('bin'));
    expect(bin.name).toBe('phosphor-export.bin');
    expect(bin.bytes).toEqual(viewer.getState().loaded?.bytes);
    expect(() => parse(bin.bytes)).not.toThrow();

    const zip = await exportFolder(folder, exportAs('zip'));
    expect(zip.name).toBe('phosphor-export-fitface.zip');
    expect([...zip.bytes.subarray(0, 4)]).toEqual(ZIP_SIGNATURE);
    expect(holds(zip.bytes, 'fitface/project.json')).toBe(true);
  });

  test('downloads the ZIP the menu picks', async () => {
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloads.push(this.download);
    });
    const screen = await render(<App />);
    await openPhosphor('phosphor-download');

    await screen.getByRole('button', { name: 'Export' }).click();
    await screen.getByRole('menuitem', { name: 'FitFace ZIP' }).click();
    await expect
      .poll(() => downloads, { timeout: EXPORT_RECOMPILE_MS })
      .toEqual(['phosphor-download-fitface.zip']);
  });
});
