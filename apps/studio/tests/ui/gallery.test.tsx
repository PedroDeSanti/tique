import type { Element, Project } from '@fit3/project';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { moved } from '@/lib/edit';
import { tryStyle } from '@/lib/style-trial';
import { progressStyles } from '@/lib/text-styles';
import { App } from '@/ui/app';
import { addStyle } from '@/ui/editing';
import { viewer } from '@/ui/viewer';

import { openPhosphor } from './phosphor';

const COMPILE_MS = 15_000;

async function savedProject(folder: FileSystemDirectoryHandle): Promise<Project> {
  const file = await (await folder.getFileHandle('face.json')).getFile();
  return JSON.parse(await file.text());
}

const inGroup = (group: string) => async (folder: FileSystemDirectoryHandle) =>
  (await savedProject(folder)).style.filter((e) => e.group === group);

const kinds = (elements: readonly Element[]) => elements.map((e) => e.kind);

describe('the widget gallery', () => {
  test('adds the time and the battery as groups, each selected at once and in the colour picked', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-gallery');
    const before = (await savedProject(folder)).style.length;

    await screen.getByRole('button', { name: 'Add', exact: true }).click();
    await screen.getByRole('menuitem', { name: 'Time' }).click();
    const styles = screen.getByRole('list', { name: 'Styles' });
    await styles.getByRole('button', { name: /Dots, large, white/ }).click();
    await expect
      .poll(async () => kinds(await inGroup('time')(folder)), { timeout: COMPILE_MS })
      .toEqual(['digit', 'digit', 'digit', 'digit']);
    const time = await inGroup('time')(folder);
    expect((await savedProject(folder)).style.slice(before)).toEqual(time);
    expect(viewer.getState().view.selected).toEqual([before, before + 1, before + 2, before + 3]);
    const picture = time[0]?.kind === 'digit' ? time[0].images[0] : undefined;
    const assets = await folder.getDirectoryHandle('assets');
    await expect(assets.getFileHandle(picture ?? '')).resolves.toBeDefined();

    await screen.getByRole('button', { name: 'Add', exact: true }).click();
    await screen.getByRole('menuitem', { name: 'Battery' }).click();
    await screen.getByRole('radio', { name: 'amber' }).click();
    await styles.getByRole('button', { name: /^Roboto Medium 16/ }).click();
    await expect
      .poll(async () => await inGroup('battery')(folder), { timeout: COMPILE_MS })
      .toMatchObject([
        { kind: 'text', source: 'Battery', font: { selector: 3, size: 16 }, color: '#ffb000' },
      ]);
    expect(viewer.getState().view.selected).toEqual([before + 4]);

    await screen.getByRole('radio', { name: 'phosphor' }).click();
    await expect
      .poll(async () => await inGroup('battery')(folder), { timeout: COMPILE_MS })
      .toMatchObject([{ kind: 'text', color: '#33ff66' }]);
  });

  test('adds a style once however fast it is clicked', async () => {
    const screen = await render(<App />);
    const folder = await openPhosphor('phosphor-gallery-twice');
    await screen.getByRole('button', { name: 'Add', exact: true }).click();
    await screen.getByRole('menuitem', { name: 'Time' }).click();
    const styles = screen.getByRole('list', { name: 'Styles' });
    await styles.getByRole('button', { name: /Dots, small, amber/ }).dblClick();
    await expect
      .poll(async () => (await inGroup('time')(folder)).length, { timeout: COMPILE_MS })
      .toBe(4);
    expect(await inGroup('time 2')(folder)).toEqual([]);
  });

  test('refuses a trial made on a face that has changed since', async () => {
    await render(<App />);
    await openPhosphor('phosphor-gallery-stale');
    const { loaded } = viewer.getState();
    const [line] = progressStyles('battery');
    if (!loaded?.project || !line)
      throw new Error('PHOSPHOR STATUS or the battery line is missing');
    const trial = tryStyle({ project: loaded.project, face: loaded.face }, line);
    if (!trial.ok) throw new Error(trial.problems.join('\n'));
    viewer.getState().edit((revision) => moved(revision, 'style', [1], { dx: 1, dy: 0 }));
    const changed = viewer.getState().loaded?.project;

    expect(await addStyle('battery', line, trial)).toEqual(['the face changed, try again']);
    expect(viewer.getState().loaded?.project).toBe(changed);
  });
});
