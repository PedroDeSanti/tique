import { aod, parse, pictureMemory, PICTURE_MEMORY_WARN_BYTES, styles } from '@fit3/format';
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

function sourceKind(source: FaceSource): string {
  return source.kind === 'project' && source.inBrowser
    ? 'Saved in this browser'
    : SOURCE_KIND[source.kind];
}

const KIB = 1024;

/**
 * The picture memory the band holds while the face compiled to `bytes` shows, against the most it
 * safely holds: pictures cut to the panel, as the band gets them, not whole as the editor draws them.
 */
function memoryOf(bytes: Uint8Array): string {
  const face = parse(bytes);
  const used = Math.max(0, ...[aod(face), ...styles(face)].map((s) => (s ? pictureMemory(s) : 0)));
  return `${Math.round(used / KIB)} KiB of ${PICTURE_MEMORY_WARN_BYTES / KIB}`;
}

function SaveToFolderButton({
  folder,
  name,
}: {
  readonly folder: FileSystemDirectoryHandle;
  readonly name: string;
}) {
  const saving = useViewer((s) => s.unsaved);
  return (
    <Hint label={canOpenFolder ? 'Save to a folder' : 'Folders need Chrome or Edge'} side="bottom">
      <IslandButton
        disabled={!canOpenFolder || saving}
        onClick={() => void saveToFolder(folder, name)}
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
    <Island className={cn('max-md:flex-wrap', className)} data-testid="title-island">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-2 pl-2 max-md:basis-full max-md:py-1.5">
        <Watch className="size-4 text-muted-foreground" />
        <div className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-[13px] font-semibold md:max-w-56" data-testid="title">
            {loaded ? (loaded.project?.name ?? loaded.source.name) : 'Tique'}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {busy
              ? 'Opening…'
              : loaded
                ? `${sourceKind(loaded.source)} · ${memoryOf(loaded.bytes)}`
                : 'Galaxy Fit3 face editor'}
          </span>
        </div>
      </div>
      <span aria-hidden className="mx-1 h-5 w-px flex-none bg-border max-md:hidden" />
      <div className="flex items-center gap-0.5 max-md:w-full max-md:justify-between">
        <OpenButtons />
        {loaded?.source.kind === 'project' && loaded.source.inBrowser ? (
          <SaveToFolderButton
            folder={loaded.source.handle}
            name={loaded.project?.name ?? loaded.source.name}
          />
        ) : null}
        {loaded?.source.kind === 'project' ? <ExportMenu folder={loaded.source.handle} /> : null}
      </div>
    </Island>
  );
}

const approximationsOf = (result: RenderResult | undefined) => [
  ...new Set(result?.approximate ?? []),
];

/** Why the preview may differ from the band, written out for screens where hints do not open. */
export function ApproximationList({ result }: { readonly result: RenderResult | undefined }) {
  const reasons = approximationsOf(result);
  if (!reasons.length) return null;
  return (
    <ul className="mx-4 mb-2 list-disc space-y-0.5 pl-4 text-[12px] text-muted-foreground">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}

/** Whether the preview is drawn exactly as the band draws it, and whether its fonts are loaded. */
export function StatusIsland({
  className,
  result,
}: {
  readonly className?: string;
  readonly result: RenderResult | undefined;
}) {
  const hasFonts = useViewer((s) => s.fonts !== undefined);
  const reasons = approximationsOf(result);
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
            Approximate preview
          </Badge>
        </Hint>
      ) : result ? (
        <Hint label="Drawn pixel for pixel as the band's firmware draws it" side="bottom">
          <Badge variant="outline" className="h-7 rounded-[9px] px-2.5 text-success">
            Exact preview
          </Badge>
        </Hint>
      ) : null}
      {hasFonts ? (
        <Hint
          label="The fonts built into the band are loaded, so text looks as on the watch"
          side="bottom"
        >
          <span className="flex h-9 items-center gap-1.5 px-2 text-[12px] text-muted-foreground">
            <TextAa className="size-4" />
            Band fonts
          </span>
        </Hint>
      ) : (
        <FontPackButton />
      )}
    </Island>
  );
}
