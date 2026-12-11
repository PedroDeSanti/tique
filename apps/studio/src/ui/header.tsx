import type { RenderResult } from '@fit3/render';

import type { FaceSource } from '@/lib/viewer-store';

import { ExportMenu } from './export-menu';
import { FloppyDisk, Info, TextAa, Watch } from './icons';
import { Hint, Island, IslandButton } from './island';
import { FontPackButton, OpenButtons } from './open-actions';
import { canOpenFolder, saveToFolder } from './open-files';
import { Badge } from './primitives/badge';
import { cn } from './primitives/utils';
import { useViewer } from './viewer';

const SOURCE_KIND = { project: 'Project folder', bin: '.bin file', stock: 'Stock face' } as const;

/** Where the face on screen comes from, in words. */
function sourceKind(source: FaceSource): string {
  return source.kind === 'project' && source.inBrowser
    ? 'In this browser'
    : SOURCE_KIND[source.kind];
}

/** Copies a face made in the browser to a folder the user picks, and opens it from there. */
function SaveToFolderButton({ folder }: { readonly folder: FileSystemDirectoryHandle }) {
  const saving = useViewer((s) => s.unsaved);
  return (
    <Hint label={canOpenFolder ? 'Save to a folder' : 'Folders need Chrome or Edge'} side="bottom">
      <IslandButton
        disabled={!canOpenFolder || saving}
        onClick={() => void saveToFolder(folder)}
        aria-label="Save to a folder"
      >
        <FloppyDisk />
      </IslandButton>
    </Hint>
  );
}

/** The face's name and source, and what can be done with it. */
export function TitleIsland({ className }: { readonly className?: string }) {
  const loaded = useViewer((s) => s.loaded);
  const busy = useViewer((s) => s.busy);
  return (
    <Island className={className} data-testid="title-island">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-2 pl-2">
        <Watch className="size-4 text-muted-foreground" />
        <div className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-[13px] font-semibold md:max-w-56" data-testid="title">
            {loaded ? (loaded.project?.name ?? loaded.source.name) : 'Fit3 Studio'}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {busy
              ? 'Opening…'
              : loaded
                ? [
                    sourceKind(loaded.source),
                    loaded.source.kind === 'project' ? 'watching' : undefined,
                    `${(loaded.bytes.length / 1024).toFixed(0)} KiB`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'Galaxy Fit3 face viewer'}
          </span>
        </div>
      </div>
      <span aria-hidden className="mx-1 h-5 w-px flex-none bg-border" />
      <OpenButtons />
      {loaded?.source.kind === 'project' && loaded.source.inBrowser ? (
        <SaveToFolderButton folder={loaded.source.handle} />
      ) : null}
      {loaded?.source.kind === 'project' ? <ExportMenu folder={loaded.source.handle} /> : null}
    </Island>
  );
}

/** Whether the render is firmware-exact, and whether the ROM fonts are loaded. */
export function StatusIsland({
  className,
  result,
}: {
  readonly className?: string;
  readonly result: RenderResult | undefined;
}) {
  const hasFonts = useViewer((s) => s.fonts !== undefined);
  const reasons = [...new Set(result?.approximate ?? [])];
  return (
    <Island className={cn('px-2', className)}>
      {reasons.length ? (
        <Hint
          label={
            reasons.slice(0, 4).join(' · ') +
            (reasons.length > 4 ? ` · +${reasons.length - 4}` : '')
          }
          side="bottom"
        >
          <Badge
            variant="outline"
            className="h-7 gap-1.5 rounded-[9px] border-warning/40 px-2.5 text-warning"
            data-testid="approximate"
          >
            <Info />
            Approximate
          </Badge>
        </Hint>
      ) : result ? (
        <Badge variant="outline" className="h-7 rounded-[9px] px-2.5 text-success">
          Firmware-exact
        </Badge>
      ) : null}
      {hasFonts ? (
        <span className="flex h-9 items-center gap-1.5 px-2 text-[12px] text-muted-foreground">
          <TextAa className="size-4" />
          ROM fonts
        </span>
      ) : (
        <FontPackButton />
      )}
    </Island>
  );
}
