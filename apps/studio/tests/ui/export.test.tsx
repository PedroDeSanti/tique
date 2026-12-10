import { parse } from '@fit3/format';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { exportFolder } from '@/lib/export';
import { App } from '@/ui/app';
import { viewer } from '@/ui/viewer';

import { openPhosphor } from './phosphor';

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

const holds = (bytes: Uint8Array, text: string) => new TextDecoder().decode(bytes).includes(text);

describe('exporting a project', () => {
  test('packs the face the folder compiles to as a bare .bin and as a FitFace ZIP', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-export');
    await expect.element(screen.getByRole('button', { name: 'Export' })).toBeEnabled();

    const bin = await exportFolder(folder, 'bin');
    expect(bin.name).toBe('phosphor-export.bin');
    expect(bin.bytes).toEqual(viewer.getState().loaded?.bytes);
    expect(() => parse(bin.bytes)).not.toThrow();

    const zip = await exportFolder(folder, 'zip');
    expect(zip.name).toBe('phosphor-export-fitface.zip');
    expect([...zip.bytes.subarray(0, 4)]).toEqual(ZIP_SIGNATURE);
    expect(holds(zip.bytes, 'fitface/project.json')).toBe(true);
    expect(holds(zip.bytes, '"exportedByVersion": "fit3-studio tique"')).toBe(true);
  });
});
