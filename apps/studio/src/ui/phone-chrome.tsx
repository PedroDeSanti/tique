import type { RenderResult } from '@fit3/render';
import { useState, type ReactNode } from 'react';

import { StatusIsland, TitleIsland } from './header';
import { FrameCorners, SlidersHorizontal, Stack } from './icons';
import { Island, IslandButton, IslandSeparator, PanelHeading } from './island';
import { Transport, ViewToggles } from './playback';
import { PreviewPanel } from './preview-panel';
import { Sheet, SheetContent, SheetTitle } from './primitives/sheet';
import { cn } from './primitives/utils';
import { Sidebar } from './sidebar';
import type { ViewportControls } from './use-viewport';
import { useViewer } from './viewer';
import { FitButton, PresetZooms, ZoomReadout } from './zoom-controls';

type SheetName = 'layers' | 'preview' | 'view';

const IN_SHEET = 'min-h-0 flex-1 rounded-none bg-transparent shadow-none';

const SHEET_TABS: readonly { name: SheetName; label: string; icon: ReactNode }[] = [
  { name: 'layers', label: 'Layers', icon: <Stack /> },
  { name: 'preview', label: 'Preview', icon: <SlidersHorizontal /> },
  { name: 'view', label: 'View', icon: <FrameCorners /> },
];

function PhoneSheet({
  title,
  open,
  onOpenChange,
  className,
  children,
}: {
  readonly title: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn(
          'max-h-[62dvh] gap-0 rounded-t-[20px] border-none bg-card pb-[env(safe-area-inset-bottom)] text-card-foreground shadow-island',
          className
        )}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <span aria-hidden className="mx-auto mt-2 h-1 w-9 flex-none rounded-full bg-border" />
        <SheetTitle className="sr-only">{title}</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}

/**
 * The phone's chrome around the stage: the title on top, the transport and the sheet tabs at the
 * bottom, and the layers, preview and view controls in bottom sheets.
 */
export function PhoneChrome({
  result,
  viewport,
  clock,
}: {
  readonly result: RenderResult | undefined;
  readonly viewport: ViewportControls;
  readonly clock: string;
}) {
  const loaded = useViewer((s) => s.loaded);
  const [sheet, setSheet] = useState<SheetName | undefined>(undefined);
  const sheetProps = (name: SheetName) => ({
    open: sheet === name,
    onOpenChange: (open: boolean) => setSheet(open ? name : undefined),
  });
  return (
    <>
      <TitleIsland className="absolute top-3 right-3 left-3" />
      {loaded ? (
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 pb-[env(safe-area-inset-bottom)]">
          <Island>
            <Transport />
            <IslandSeparator />
            <FitButton controls={viewport} />
            <ZoomReadout controls={viewport} />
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
      <PhoneSheet title="Layers" className="h-[62dvh]" {...sheetProps('layers')}>
        <Sidebar className={IN_SHEET} boxes={result?.boxes ?? []} />
      </PhoneSheet>
      <PhoneSheet title="Preview" className="overflow-y-auto" {...sheetProps('preview')}>
        <StatusIsland className="mx-2 mt-2 self-start bg-transparent shadow-none" result={result} />
        <PreviewPanel className={`${IN_SHEET} overflow-visible`} clock={clock} />
      </PhoneSheet>
      <PhoneSheet title="View" {...sheetProps('view')}>
        <PanelHeading>
          <FrameCorners /> View
        </PanelHeading>
        <div className="flex flex-wrap items-center gap-1 px-2 pb-3">
          <PresetZooms controls={viewport} />
          <IslandSeparator />
          <ViewToggles />
        </div>
      </PhoneSheet>
    </>
  );
}
