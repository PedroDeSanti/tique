import { errorMessage } from '@fit3/format';

import { exportFolder, type ExportedFile, type ExportKind } from '@/lib/export';

import { DownloadSimple } from './icons';
import { Hint, IslandButton } from './island';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './primitives/dropdown-menu';
import { useViewer, viewer } from './viewer';

const EXPORTS: readonly { kind: ExportKind; label: string }[] = [
  { kind: 'zip', label: 'FitFace ZIP' },
  { kind: 'bin', label: 'Bare .bin' },
];

function download({ name, bytes }: ExportedFile): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes]));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function exportProject(kind: ExportKind): Promise<void> {
  const { loaded, request, fail } = viewer.getState();
  if (loaded?.source.kind !== 'project') return;
  try {
    download(await exportFolder(loaded.source.handle, kind));
  } catch (e) {
    fail(request, [`exporting ${loaded.source.name}: ${errorMessage(e)}`]);
  }
}

/** Downloads the project folder's face, as FitFace imports it or as the bare `.bin`. */
export function ExportMenu() {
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
        {EXPORTS.map(({ kind, label }) => (
          <DropdownMenuItem key={kind} onSelect={() => void exportProject(kind)}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
