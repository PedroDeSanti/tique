import { errorMessage } from '@fit3/format';

import { EXPORTS, exportFolder, type Export, type ExportedFile } from '@/lib/export';

import { DownloadSimple } from './icons';
import { Hint, IslandButton } from './island';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './primitives/dropdown-menu';
import { useViewer, viewer } from './viewer';

function download({ name, bytes }: ExportedFile): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href));
}

async function exportProject(folder: FileSystemDirectoryHandle, how: Export): Promise<void> {
  try {
    download(await exportFolder(folder, how));
  } catch (e) {
    const { request, fail } = viewer.getState();
    fail(request, [`exporting ${folder.name}: ${errorMessage(e)}`]);
  }
}

/** Downloads the project in `folder`, as FitFace imports it or as the bare `.bin`. */
export function ExportMenu({ folder }: { readonly folder: FileSystemDirectoryHandle }) {
  const saving = useViewer((s) => s.unsaved);
  return (
    <DropdownMenu>
      <Hint label={saving ? 'Saving the last edit…' : 'Export'}>
        <DropdownMenuTrigger asChild disabled={saving}>
          <IslandButton aria-label="Export">
            <DownloadSimple />
          </IslandButton>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="start" className="rounded-[12px]">
        {EXPORTS.map((how) => (
          <DropdownMenuItem key={how.kind} onSelect={() => void exportProject(folder, how)}>
            {how.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
