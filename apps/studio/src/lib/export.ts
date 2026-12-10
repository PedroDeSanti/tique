/**
 * Exporting a project folder for the watch: the bare `.bin`, or the ZIP FitFace imports.
 *
 * @module
 */

import { fitfaceZip } from '@fit3/project';

import { folderReader } from './folder.ts';
import { loadProject } from './project.ts';
import { fetchStock } from './stock.ts';

export type ExportKind = 'bin' | 'zip';

export interface ExportedFile {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

const EXPORTED_BY = 'tique';

/**
 * The project in `folder` compiled afresh and packed as `kind`: what the folder holds, whatever the
 * screen shows. A face that fails validation is refused, since the watch may not boot with it.
 */
export async function exportFolder(
  folder: FileSystemDirectoryHandle,
  kind: ExportKind
): Promise<ExportedFile> {
  const { project, bytes, issues } = await loadProject(folderReader(folder), fetchStock);
  const errors = issues.filter((issue) => issue.severity === 'error');
  if (errors.length > 0)
    throw new Error(`it does not validate: ${errors.map((e) => e.message).join('; ')}`);
  return kind === 'zip'
    ? {
        name: `${folder.name}-fitface.zip`,
        bytes: new Uint8Array(fitfaceZip(bytes, project.faceId, project.name, EXPORTED_BY)),
      }
    : { name: `${folder.name}.bin`, bytes: new Uint8Array(bytes) };
}
