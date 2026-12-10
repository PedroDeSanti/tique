import type { RenderResult } from '@fit3/render';

import { ExportMenu } from './export-menu';
import { Info, TextAa, Watch } from './icons';
import { Hint, Island } from './island';
import { FontPackButton, OpenButtons } from './open-actions';
import { Badge } from './primitives/badge';
import { cn } from './primitives/utils';
import { useViewer } from './viewer';

const SOURCE_KIND = { project: 'Project folder', bin: '.bin file', stock: 'Stock face' } as const;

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
                    SOURCE_KIND[loaded.source.kind],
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
      {loaded?.source.kind === 'project' ? <ExportMenu folder={loaded.source.handle} /> : null}
    </Island>
  );
}

/** Whether the render is firmware-exact, and where the ROM fonts come from. */
export function StatusIsland({
  className,
  result,
}: {
  readonly className?: string;
  readonly result: RenderResult | undefined;
}) {
  const fontsFrom = useViewer((s) => s.fonts?.from);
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
      {fontsFrom ? (
        <span className="flex h-9 items-center gap-1.5 px-2 text-[12px] text-muted-foreground">
          <TextAa className="size-4" />
          ROM fonts {fontsFrom === 'dev' ? '(dev)' : ''}
        </span>
      ) : (
        <FontPackButton />
      )}
    </Island>
  );
}
