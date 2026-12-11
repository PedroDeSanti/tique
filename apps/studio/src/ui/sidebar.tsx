import type { Area } from '@fit3/render';
import { useState } from 'react';

import { CheckCircle, Warning, WarningCircle } from './icons';
import { Inspector } from './inspector';
import { Panel } from './island';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './primitives/collapsible';
import { LayersPanel } from './layers-panel';
import { cn } from './primitives/utils';
import { useViewer } from './viewer';

interface Finding {
  readonly severity: 'error' | 'warning';
  readonly text: string;
}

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
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex max-h-[45%] flex-none flex-col border-t"
    >
      <CollapsibleTrigger className="flex h-9 flex-none items-center justify-between px-3 text-[12px] font-medium text-muted-foreground hover:text-foreground max-md:h-11">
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
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-h-0 flex-col">
        {findings.length > 0 ? (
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
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The left panel: the layers, boxed by the render's `boxes`, the selected element of a project, and
 * the validation summary.
 */
export function Sidebar({
  className,
  boxes,
}: {
  readonly className?: string;
  readonly boxes: readonly (Area | null)[];
}) {
  return (
    <Panel className={className} aria-label="Face">
      <LayersPanel boxes={boxes} />
      <Inspector boxes={boxes} />
      <Validation />
    </Panel>
  );
}
