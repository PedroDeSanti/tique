import { errorMessage } from '@fit3/format';
import { render, type RenderResult } from '@fit3/render';

import { BODY } from '@/lib/device';
import { drawsPixelsAt } from '@/lib/pixel-grid';
import { previewClock, renderOptions } from '@/lib/viewer-store';

import { DeskChrome } from './desk-chrome';
import {
  useAnimation,
  useDevFontPack,
  useDropOpen,
  useFolderWatch,
  useNow,
  useShortcuts,
} from './hooks';
import { EmptyStage, ProblemNotice } from './notices';
import { PhoneChrome } from './phone-chrome';
import { TooltipProvider } from './primitives/tooltip';
import { usePhoneLayout } from './use-media-query';
import { useViewport } from './use-viewport';
import { useViewer } from './viewer';
import { PixelView } from './pixel-view';
import { ViewportStage } from './viewport-stage';
import { WatchCanvas } from './watch-canvas';

/** The stage's edges the desktop's floating panels cover. */
const DESK_INSETS = { top: 64, right: 320, bottom: 72, left: 320 } as const;

/** The stage's edges the phone's title and bottom dock cover. */
const PHONE_INSETS = { top: 72, right: 12, bottom: 140, left: 12 } as const;

function renderSafely(...args: Parameters<typeof render>): RenderResult | string {
  try {
    return render(...args);
  } catch (e) {
    return errorMessage(e);
  }
}

/**
 * The viewer: the watch on a stage that zooms and pans, with floating panels around it on a desktop
 * and bottom sheets on a phone.
 */
export function App() {
  const loaded = useViewer((s) => s.loaded);
  const preview = useViewer((s) => s.preview);
  const fonts = useViewer((s) => s.fonts);
  const hoverLayer = useViewer((s) => s.view.hoverLayer);
  const grid = useViewer((s) => s.view.grid);
  const mask = useViewer((s) => s.view.mask);
  const activeArea = useViewer((s) => s.view.activeArea);
  const hiddenLayers = useViewer((s) => s.view.hiddenLayers);
  const soloLayer = useViewer((s) => s.view.soloLayer);
  const layerView = { hiddenLayers, soloLayer };
  const now = useNow(preview.live);
  const dragging = useDropOpen();
  useAnimation();
  useFolderWatch();
  useDevFontPack();
  const phone = usePhoneLayout();
  const viewport = useViewport({ content: BODY, insets: phone ? PHONE_INSETS : DESK_INSETS });
  useShortcuts(viewport);

  const out = loaded
    ? renderSafely(loaded.face, renderOptions(preview, fonts, now, layerView))
    : undefined;
  const result = typeof out === 'object' ? out : undefined;
  const outline = hoverLayer === undefined ? null : (result?.boxes[hoverLayer] ?? null);

  const Chrome = phone ? PhoneChrome : DeskChrome;

  return (
    <TooltipProvider>
      <main className="fixed inset-0 overflow-hidden bg-background">
        {result ? (
          <ViewportStage
            controls={viewport}
            content={BODY}
            screen={
              viewport.view && drawsPixelsAt(viewport.view.scale) ? (
                <PixelView
                  face={result}
                  view={viewport.view}
                  marks={{ grid, mask, activeArea, outline }}
                />
              ) : null
            }
          >
            <WatchCanvas result={result} outline={outline} />
          </ViewportStage>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            {typeof out === 'string' ? (
              <p className="text-[13px] text-destructive">The renderer failed: {out}</p>
            ) : (
              <EmptyStage />
            )}
          </div>
        )}
        <Chrome result={result} viewport={viewport} clock={previewClock(preview, now)} />
        <ProblemNotice />

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-[20px] border-2 border-dashed border-ring/60 bg-background/60 text-sm font-medium">
            Drop a project folder or a .bin
          </div>
        ) : null}
      </main>
    </TooltipProvider>
  );
}
