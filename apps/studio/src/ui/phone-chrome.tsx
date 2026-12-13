import type { RenderResult } from '@fit3/render';
import { useEffect, useState, type ReactNode } from 'react';

import { ApproximationList, StatusIsland, TitleIsland } from './header';
import { FrameCorners, SlidersHorizontal, Stack } from './icons';
import { Island, IslandButton, IslandSeparator, PanelHeading } from './island';
import { Transport, ViewToggles } from './playback';
import { PreviewPanel } from './preview-panel';
import { Sheet, SheetClose, SheetContent, SheetTitle } from './primitives/sheet';
import { cn } from './primitives/utils';
import { PhoneSidebar } from './sidebar';
import type { ViewportControls } from './use-viewport';
import { useViewer } from './viewer';
import { ZoomControls } from './zoom-controls';

type SheetName = 'layers' | 'preview' | 'view';

const IN_SHEET = 'min-h-0 flex-1 rounded-none bg-transparent shadow-none';

const SHEET_TABS: readonly { name: SheetName; label: string; icon: ReactNode }[] = [
  { name: 'layers', label: 'Layers', icon: <Stack /> },
  { name: 'preview', label: 'Preview', icon: <SlidersHorizontal /> },
  { name: 'view', label: 'View', icon: <FrameCorners /> },
];

/** A ref callback whose element's height `onHeight` hears whenever it changes, and 0 once it goes. */
function useReportedHeight(onHeight: (height: number) => void) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) onHeight(Math.round(entry.borderBoxSize[0]?.blockSize ?? 0));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      onHeight(0);
    };
  }, [element, onHeight]);
  return setElement;
}

/**
 * A bottom sheet that leaves the stage in view and in reach: no shade over it, and a tap on the
 * watch selects a layer instead of closing the sheet, whose height `onHeight` hears so the watch
 * fits above it.
 */
function PhoneSheet({
  title,
  open,
  onOpenChange,
  onHeight,
  className,
  children,
}: {
  readonly title: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onHeight: (height: number) => void;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const reportHeight = useReportedHeight(onHeight);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        ref={reportHeight}
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        onInteractOutside={(event) => event.preventDefault()}
        className={cn(
          'max-h-[62dvh] gap-0 rounded-t-[20px] border-none bg-card pb-[env(safe-area-inset-bottom)] text-card-foreground shadow-island',
          className
        )}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <SheetClose
          aria-label={`Close ${title.toLowerCase()}`}
          className="flex h-11 w-full flex-none items-center justify-center"
        >
          <span aria-hidden className="h-1 w-9 rounded-full bg-border" />
        </SheetClose>
        <SheetTitle className="sr-only">{title}</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}

/**
 * The phone's chrome around the stage: the title on top, the transport and the sheet tabs at the
 * bottom, and the layers, preview and view controls in bottom sheets. An open sheet takes the
 * title's place too, so the watch has the room above it.
 */
export function PhoneChrome({
  result,
  viewport,
  clock,
  onSheetHeight,
}: {
  readonly result: RenderResult | undefined;
  readonly viewport: ViewportControls;
  readonly clock: string;
  readonly onSheetHeight: (height: number) => void;
}) {
  const loaded = useViewer((s) => s.loaded);
  const [sheet, setSheet] = useState<SheetName | undefined>(undefined);
  const sheetProps = (name: SheetName) => ({
    open: sheet === name,
    onOpenChange: (open: boolean) => setSheet(open ? name : undefined),
    onHeight: onSheetHeight,
  });
  return (
    <>
      {sheet ? null : <TitleIsland className="absolute top-3 right-3 left-3" />}
      {loaded ? (
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 pb-[env(safe-area-inset-bottom)]">
          <Island>
            <Transport />
            <IslandSeparator />
            <ZoomControls controls={viewport} />
          </Island>
          <Island className="grid w-full grid-cols-3">
            {SHEET_TABS.map((tab) => (
              <IslandButton
                key={tab.name}
                aria-haspopup="dialog"
                aria-expanded={sheet === tab.name}
                onClick={() => setSheet(tab.name)}
              >
                {tab.icon}
                {tab.label}
              </IslandButton>
            ))}
          </Island>
        </div>
      ) : null}
      <PhoneSheet title="Layers" className="h-[52dvh]" {...sheetProps('layers')}>
        <PhoneSidebar className={IN_SHEET} boxes={result?.boxes ?? []} />
      </PhoneSheet>
      <PhoneSheet title="Preview" className="overflow-y-auto" {...sheetProps('preview')}>
        <StatusIsland className="mx-2 mt-2 self-start bg-transparent shadow-none" result={result} />
        <ApproximationList result={result} />
        <PreviewPanel className={`${IN_SHEET} overflow-visible`} clock={clock} />
      </PhoneSheet>
      <PhoneSheet title="View" {...sheetProps('view')}>
        <PanelHeading>
          <FrameCorners /> View
        </PanelHeading>
        <div className="flex flex-wrap items-center gap-1 px-2 pb-3">
          <ViewToggles />
        </div>
      </PhoneSheet>
    </>
  );
}
