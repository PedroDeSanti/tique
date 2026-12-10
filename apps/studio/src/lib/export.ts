/**
 * Exporting a project folder for the watch: the bare `.bin`, or the ZIP FitFace imports.
 *
 * @module
 */

import { fitfaceZip, type Project } from '@fit3/project';

import { folderReader } from './folder.ts';
import { loadProject } from './project.ts';
import { fetchStock } from './stock.ts';

export interface ExportedFile {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** Who FitFace's `project.json` says exported the face. */
const PRODUCER = 'web app';

/** The ways to export a face: a label for the menu, and how to pack the compiled bytes. */
export const EXPORTS = [
  {
    kind: 'zip',
    label: 'FitFace ZIP',
    pack: (folder: string, project: Project, bytes: Uint8Array<ArrayBuffer>): ExportedFile => ({
      name: `${folder}-fitface.zip`,
      bytes: fitfaceZip(bytes, project.faceId, project.name, PRODUCER),
    }),
  },
  {
    kind: 'bin',
    label: 'Bare .bin',
    pack: (folder: string, _project: Project, bytes: Uint8Array<ArrayBuffer>): ExportedFile => ({
      name: `${folder}.bin`,
      bytes,
    }),
  },
] as const;

export type Export = (typeof EXPORTS)[number];

/**
 * The project in `folder` compiled afresh and packed as `how` says. The face on screen follows an edit
 * before its bytes do, since only the folder's recompile makes them, so the export compiles what
 * the folder holds. A face that fails validation is refused, since the watch may not boot with it.
 */
export async function exportFolder(
  folder: FileSystemDirectoryHandle,
  how: Export
): Promise<ExportedFile> {
  const { project, bytes, issues } = await loadProject(folderReader(folder), fetchStock);
  const errors = issues.filter((issue) => issue.severity === 'error');
  if (errors.length > 0)
    throw new Error(`it does not validate: ${errors.map((e) => e.message).join('; ')}`);
  return how.pack(folder.name, project, bytes);
}
