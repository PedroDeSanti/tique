import { useState } from 'react';

import { layersOf } from '@/lib/layers';
import { shownStyle } from '@/lib/viewer-store';

import { CheckCircle, Stack, Warning, WarningCircle } from './icons';
import { Panel, PanelHeading } from './island';
import { cn } from './primitives/utils';
import { viewer, useViewer } from './viewer';

/** One finding of the validation summary. */
interface Finding {
  readonly severity: 'error' | 'warning';
  readonly text: string;
}

/** The layers of the shown style; hovering one outlines its bounds on the canvas. */
function Layers() {
  const loaded = useViewer((s) => s.loaded);
  const aod = useViewer((s) => s.preview.aod);
  const hover = useViewer((s) => s.view.hoverLayer);
  if (!loaded) return null;
  const style = shownStyle(loaded.face, { aod });
  const elements = aod ? loaded.project?.aod : loaded.project?.style;
  const layers = style
    ? layersOf(
        style,
        elements?.map((e) => e.id)
      )
    : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeading aside={<span className="font-mono tabular-nums">{layers.length}</span>}>
        <Stack /> {aod ? 'AOD layers' : 'Layers'}
      </PanelHeading>
      <ol className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5" aria-label="Layers">
        {layers.toReversed().map((layer) => (
          <li
            key={layer.index}
            onPointerEnter={() => viewer.getState().setView({ hoverLayer: layer.index })}
            onPointerLeave={() => viewer.getState().setView({ hoverLayer: undefined })}
            className={cn(
              'grid grid-cols-[1.5rem_1fr_auto] items-baseline gap-x-2 rounded-[10px] px-2 py-1.5 text-[13px]',
              hover === layer.index && 'bg-accent'
            )}
          >
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {layer.index}
            </span>
            <span className="truncate font-medium">{layer.id ?? layer.type}</span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {layer.bounds ? `${layer.bounds.x},${layer.bounds.y}` : ''}
            </span>
            <span />
            <span className="col-span-2 truncate text-[12px] text-muted-foreground">
              {[
                layer.id ? layer.type : undefined,
                layer.source,
                layer.frames > 1 ? `${layer.frames} frames` : undefined,
                layer.bounds ? `${layer.bounds.width}×${layer.bounds.height}` : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Everything `validate`, the compiler and the last load said, errors first. */
function Validation() {
  const loaded = useViewer((s) => s.loaded);
  const problems = useViewer((s) => s.problems);
  const [open, setOpen] = useState(true);
  const findings: Finding[] = [
    ...problems.map((text) => ({ severity: 'error' as const, text })),
    ...(loaded?.issues ?? []).map((i) => ({
      severity: i.severity === 'error' ? ('error' as const) : ('warning' as const),
      text: `${i.code}: ${i.message}`,
    })),
    ...(loaded?.warnings ?? []).map((text) => ({ severity: 'warning' as const, text })),
  ]
    .filter((f, i, all) => all.findIndex((g) => g.text === f.text) === i)
    .toSorted((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  return (
    <div className="flex max-h-[45%] flex-none flex-col border-t">
      <button
        type="button"
        className="flex h-9 flex-none items-center justify-between px-3 text-[12px] font-medium text-muted-foreground hover:text-foreground"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span className="flex items-center gap-1.5">
          {errors ? (
            <WarningCircle className="text-destructive" />
          ) : warnings ? (
            <Warning className="text-warning" />
          ) : (
            <CheckCircle className="text-success" />
          )}
          Validation
        </span>
        <span className="font-mono tabular-nums">
          {errors} errors · {warnings} warnings
        </span>
      </button>
      {open && findings.length > 0 ? (
        <ul
          className="min-h-0 overflow-y-auto px-3 pb-3 text-[12px] leading-snug"
          aria-label="Validation"
        >
          {findings.map((f) => (
            <li key={`${f.severity} ${f.text}`} className="flex gap-2 py-1">
              <span
                className={cn(
                  'mt-1.5 size-1.5 flex-none rounded-full',
                  f.severity === 'error' ? 'bg-destructive' : 'bg-warning'
                )}
              />
              <span className="break-words text-muted-foreground">{f.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The left panel: layers above the validation summary. */
export function Sidebar({ className }: { readonly className?: string }) {
  return (
    <Panel className={className} aria-label="Face">
      <Layers />
      <Validation />
    </Panel>
  );
}
