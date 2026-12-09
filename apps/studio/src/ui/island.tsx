import type { ComponentProps, ReactNode } from 'react';

import { Button } from '@/ui/primitives/button';
import { Toggle } from '@/ui/primitives/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/primitives/tooltip';
import { cn } from '@/ui/primitives/utils';
import { useCoarsePointer } from '@/ui/use-media-query';

export function Island({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'z-10 flex items-center gap-0.5 rounded-[14px] bg-card p-1 text-card-foreground shadow-island',
        className
      )}
      {...props}
    />
  );
}

/** A floating panel: an island that holds sections instead of a row of buttons. */
export function Panel({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'z-10 flex flex-col overflow-hidden rounded-[16px] bg-card text-card-foreground shadow-island',
        className
      )}
      {...props}
    />
  );
}

export function PanelHeading({
  children,
  aside,
}: {
  readonly children: ReactNode;
  readonly aside?: ReactNode;
}) {
  return (
    <div className="flex h-9 flex-none items-center justify-between px-3 text-[12px] font-medium text-muted-foreground">
      <span className="flex items-center gap-1.5">{children}</span>
      {aside}
    </div>
  );
}

export function IslandButton({
  className,
  variant = 'ghost',
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      className={cn(
        'h-9 min-w-9 gap-1.5 rounded-[10px] max-md:h-11 max-md:min-w-11 px-2.5 text-[13px] font-medium transition-[background-color,transform] duration-100 ease-(--ease) active:scale-[0.97] has-[>svg]:px-2.5',
        className
      )}
      variant={variant}
      {...props}
    />
  );
}

/** A toggle sized like an island's buttons. */
export function IslandToggle({ className, ...props }: ComponentProps<typeof Toggle>) {
  return (
    <Toggle
      className={cn(
        'h-9 min-w-9 rounded-[10px] data-[state=on]:bg-accent max-md:h-11 max-md:min-w-11',
        className
      )}
      {...props}
    />
  );
}

export function IslandSeparator() {
  return <span aria-hidden className="mx-1 h-5 w-px flex-none bg-border" />;
}

/**
 * A tooltip with a control's name and its key; none on a coarse pointer, where a tap would focus
 * the control and leave the tooltip open.
 */
export function Hint({
  label,
  shortcut,
  side = 'top',
  children,
}: {
  readonly label: string;
  readonly shortcut?: string;
  readonly side?: 'top' | 'bottom' | 'left' | 'right';
  readonly children: ReactNode;
}) {
  const coarse = useCoarsePointer();

  if (coarse) return children;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="text-xs font-medium" side={side} sideOffset={8}>
        {label}
        {shortcut === undefined ? null : (
          <kbd className="ml-3 font-mono text-[11px] text-background/70">{shortcut}</kbd>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
