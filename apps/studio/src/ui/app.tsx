import { errorMessage } from '@fit3/format';
import { render, type RenderOptions, type RenderResult } from '@fit3/render';
import { useMemo, useState } from 'react';

import { BODY } from '@/lib/device';
import { moved } from '@/lib/edit';
import { boxAround } from '@/lib/layers';
import type { Resize } from '@/lib/resize';
import { transformedPixels } from '@/lib/transform-preview';
import { previewClock, renderOptions } from '@/lib/viewer-store';

import { DeskChrome } from './desk-chrome';
import { listShown } from './editing';
import {
  useAnimation,
  useFontPack,
  useDropOpen,
  useFolderWatch,
  useLastFace,
  useNoPageZoom,
  useNow,
  useShortcuts,
  useWriteBack,
} from './hooks';
import { EditNotice, EmptyFaceHint, EmptyStage, ProblemNotice } from './notices';
import { PhoneChrome } from './phone-chrome';
import { TooltipProvider } from './primitives/tooltip';
import { usePhoneLayout } from './use-media-query';
import { useViewport } from './use-viewport';
import { useViewer } from './viewer';
import { PixelView } from './pixel-view';
import { canResizeIn } from './resizing';
import { SizeReadout } from './transform-box';
import { ViewportStage } from './viewport-stage';
import { WatchCanvas } from './watch-canvas';

/** The stage's edges the desktop's floating panels cover. */
const DESK_INSETS = { top: 64, right: 320, bottom: 72, left: 320 } as const;

/** The stage's edges the phone's title and bottom dock cover. */
const PHONE_INSETS = { top: 124, right: 12, bottom: 140, left: 12 } as const;

/** The gap kept around the watch while a sheet, which hides the title, is open below it. */
const SHEET_GAP = 12;

/** The phone's insets; with a sheet `sheetHeight` tall open, the watch fills the room above it. */
const phoneInsets = (sheetHeight: number) =>
  sheetHeight > 0
    ? { ...PHONE_INSETS, top: SHEET_GAP, bottom: sheetHeight + SHEET_GAP }
    : PHONE_INSETS;

function renderSafely(...args: Parameters<typeof render>): RenderResult | string {
  try {
    return render(...args);
  } catch (e) {
    return errorMessage(e);
  }
}

const withoutLayers = (options: RenderOptions, indices: readonly number[]): RenderOptions => ({
  ...options,
  visible: (index) => !indices.includes(index) && (options.visible?.(index) ?? true),
});

/** `shown` with the selection stretched as `transform` says; its boxes stay the drawn ones. */
const transformPreview = (shown: RenderResult, without: RenderResult, transform: Resize) => ({
  ...shown,
  rgba: transformedPixels(shown.rgba, without.rgba, transform),
});

/**
 * The viewer: the watch on a stage that zooms and pans, with floating panels around it on a desktop
 * and bottom sheets on a phone.
 */
export function App() {
  const loaded = useViewer((s) => s.loaded);
  const preview = useViewer((s) => s.preview);
  const fonts = useViewer((s) => s.fonts);
  const hoverLayer = useViewer((s) => s.view.hoverLayer);
  const hiddenLayers = useViewer((s) => s.view.hiddenLayers);
  const soloLayer = useViewer((s) => s.view.soloLayer);
  const selected = useViewer((s) => s.view.selected);
  const elementDrag = useViewer((s) => s.view.drag);
  const transform = useViewer((s) => s.view.transform);
  const resizable = useViewer(canResizeIn);
  const layerView = { hiddenLayers, soloLayer };
  const now = useNow(preview.live);
  const dragging = useDropOpen();
  useAnimation();
  useFolderWatch();
  useLastFace();
  useFontPack();
  useNoPageZoom();
  useWriteBack();
  const phone = usePhoneLayout();
  const [sheetHeight, setSheetHeight] = useState(0);
  const insets = useMemo(
    () => (phone ? phoneInsets(sheetHeight) : DESK_INSETS),
    [phone, sheetHeight]
  );
  const viewport = useViewport({ content: BODY, insets });
  useShortcuts(viewport);

  const project = loaded?.project;
  const face =
    loaded && project && elementDrag
      ? moved({ project, face: loaded.face }, listShown(), selected, elementDrag).face
      : loaded?.face;
  const options = renderOptions(preview, fonts, now, layerView);
  const out = face ? renderSafely(face, options) : undefined;
  const shown = typeof out === 'object' ? out : undefined;
  const without =
    face && transform ? renderSafely(face, withoutLayers(options, selected)) : undefined;
  const result =
    shown && transform && typeof without === 'object'
      ? transformPreview(shown, without, transform)
      : shown;
  const boxAt = (index: number | undefined) =>
    index === undefined ? null : (result?.boxes[index] ?? null);
  const selection = transform?.to ?? boxAround(selected.map(boxAt));

  return (
    <TooltipProvider>
      <main className="fixed inset-0 overflow-hidden bg-background">
        {result ? (
          <ViewportStage
            controls={viewport}
            content={BODY}
            screen={
              viewport.view ? (
                <>
                  <PixelView
                    face={result}
                    view={viewport.view}
                    outline={boxAt(hoverLayer)}
                    selection={selection}
                    handles={resizable ? selection : null}
                  />
                  <SizeReadout boxes={result.boxes} view={viewport.view} />
                </>
              ) : null
            }
          >
            <WatchCanvas boxes={result.boxes} scale={viewport.view?.scale ?? 1} />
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
        {phone ? (
          <PhoneChrome
            result={result}
            viewport={viewport}
            clock={previewClock(preview, now)}
            onSheetHeight={setSheetHeight}
          />
        ) : (
          <DeskChrome result={result} viewport={viewport} clock={previewClock(preview, now)} />
        )}
        <ProblemNotice />
        <EmptyFaceHint />
        <EditNotice />

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-[20px] border-2 border-dashed border-ring/60 bg-background/60 text-sm font-medium">
            Drop a project folder or a .bin
          </div>
        ) : null}
      </main>
    </TooltipProvider>
  );
}
