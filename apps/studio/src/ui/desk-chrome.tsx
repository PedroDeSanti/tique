import type { RenderResult } from '@fit3/render';

import { StatusIsland, TitleIsland } from './header';
import { PixelReadout } from './pixel-readout';
import { Playback } from './playback';
import { PreviewPanel } from './preview-panel';
import { Sidebar } from './sidebar';
import type { ViewportControls } from './use-viewport';
import { useViewer } from './viewer';

/** The desktop's panels around the stage: layers on the left, the preview on the right. */
export function DeskChrome({
  result,
  viewport,
  clock,
}: {
  readonly result: RenderResult | undefined;
  readonly viewport: ViewportControls;
  readonly clock: string;
}) {
  const loaded = useViewer((s) => s.loaded);
  return (
    <>
      <TitleIsland className="absolute top-4 left-4" />
      <StatusIsland className="absolute top-4 right-4" result={result} />
      {result ? (
        <div className="pointer-events-none absolute top-6 left-1/2 flex h-5 -translate-x-1/2 items-center font-mono text-[11px] text-muted-foreground tabular-nums">
          <PixelReadout result={result} />
        </div>
      ) : null}
      {loaded ? (
        <>
          <Sidebar className="absolute top-20 bottom-4 left-4 w-72" boxes={result?.boxes ?? []} />
          <PreviewPanel className="absolute top-20 right-4 w-72" clock={clock} />
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
            <Playback viewport={viewport} />
          </div>
        </>
      ) : null}
    </>
  );
}
