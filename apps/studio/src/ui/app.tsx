import { errorMessage } from '@fit3/format';
import { render, type RenderResult } from '@fit3/render';

import { BODY } from '@/lib/device';
import { previewClock, renderOptions } from '@/lib/viewer-store';

import {
  useAnimation,
  useDevFontPack,
  useDropOpen,
  useFolderWatch,
  useNow,
  useShortcuts,
} from './hooks';
import { Info, TextAa, Watch, WarningCircle } from './icons';
import { Hint, Island } from './island';
import { FontPackButton, OpenButtons } from './open-actions';
import { canOpenFolder } from './open-files';
import { PixelReadout } from './pixel-readout';
import { Playback } from './playback';
import { PreviewPanel } from './preview-panel';
import { Badge } from './primitives/badge';
import { TooltipProvider } from './primitives/tooltip';
import { Sidebar } from './sidebar';
import { useViewport } from './use-viewport';
import { useViewer } from './viewer';
import { ViewportStage } from './viewport-stage';
import { WatchCanvas } from './watch-canvas';

/** The stage's edges the floating panels cover on a desktop. */
const DESKTOP_INSETS = { top: 64, right: 320, bottom: 72, left: 320 } as const;

const SOURCE_KIND = { project: 'Project folder', bin: '.bin file', stock: 'Stock face' } as const;

function renderSafely(...args: Parameters<typeof render>): RenderResult | string {
  try {
    return render(...args);
  } catch (e) {
    return errorMessage(e);
  }
}

function TitleIsland() {
  const loaded = useViewer((s) => s.loaded);
  const busy = useViewer((s) => s.busy);
  return (
    <Island className="absolute top-4 left-4">
      <div className="flex items-center gap-2.5 pr-2 pl-2">
        <Watch className="size-4 text-muted-foreground" />
        <div className="grid leading-tight">
          <span className="max-w-56 truncate text-[13px] font-semibold" data-testid="title">
            {loaded ? (loaded.project?.name ?? loaded.source.name) : 'Fit3 Studio'}
          </span>
          <span className="text-[11px] text-muted-foreground">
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
    </Island>
  );
}

function StatusIsland({ result }: { readonly result: RenderResult | undefined }) {
  const fontsFrom = useViewer((s) => s.fonts?.from);
  const reasons = [...new Set(result?.approximate ?? [])];
  return (
    <Island className="absolute top-4 right-4 px-2">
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

function EmptyStage() {
  return (
    <div className="flex max-w-sm flex-col items-center gap-5 text-center">
      <div className="grid size-14 place-items-center rounded-[18px] bg-card shadow-island">
        <Watch className="size-6 text-muted-foreground" />
      </div>
      <div className="grid gap-1.5">
        <h1 className="text-lg font-semibold">Open a watch face</h1>
        <p className="text-[13px] text-balance text-muted-foreground">
          A project folder (
          {canOpenFolder ? 'live-reloads when its files change' : 'Chrome or Edge only'}), a{' '}
          <span className="font-mono">.bin</span>, or a stock face from Samsung’s catalogue. You can
          also drop a folder or a <span className="font-mono">.bin</span> here.
        </p>
      </div>
      <Island>
        <OpenButtons labels />
      </Island>
    </div>
  );
}

/** The viewer: a desk with the watch in the middle and floating panels around it. */
export function App() {
  const loaded = useViewer((s) => s.loaded);
  const preview = useViewer((s) => s.preview);
  const fonts = useViewer((s) => s.fonts);
  const hoverLayer = useViewer((s) => s.view.hoverLayer);
  const hiddenLayers = useViewer((s) => s.view.hiddenLayers);
  const soloLayer = useViewer((s) => s.view.soloLayer);
  const layerView = { hiddenLayers, soloLayer };
  const problems = useViewer((s) => s.problems);
  const now = useNow(preview.live);
  const dragging = useDropOpen();
  useAnimation();
  useFolderWatch();
  useDevFontPack();
  const viewport = useViewport({ content: BODY, insets: DESKTOP_INSETS });
  useShortcuts(viewport);

  const out = loaded
    ? renderSafely(loaded.face, renderOptions(preview, fonts, now, layerView))
    : undefined;
  const result = typeof out === 'object' ? out : undefined;
  const outline = hoverLayer === undefined ? null : (result?.boxes[hoverLayer] ?? null);

  return (
    <TooltipProvider>
      <main className="fixed inset-0 overflow-hidden bg-background">
        {result ? (
          <>
            <ViewportStage controls={viewport} content={BODY}>
              <WatchCanvas result={result} outline={outline} scale={viewport.view?.scale ?? 1} />
            </ViewportStage>
            <div className="pointer-events-none absolute top-6 left-1/2 flex h-5 -translate-x-1/2 items-center font-mono text-[11px] text-muted-foreground tabular-nums">
              <PixelReadout result={result} />
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            {typeof out === 'string' ? (
              <p className="text-[13px] text-destructive">The renderer failed: {out}</p>
            ) : (
              <EmptyStage />
            )}
          </div>
        )}

        <TitleIsland />
        <StatusIsland result={result} />
        {loaded ? (
          <>
            <Sidebar className="absolute top-20 bottom-4 left-4 w-72" boxes={result?.boxes ?? []} />
            <PreviewPanel
              className="absolute top-20 right-4 w-72"
              clock={previewClock(preview, now)}
            />
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
              <Playback viewport={viewport} />
            </div>
          </>
        ) : null}

        {problems.length && loaded ? (
          <div
            role="alert"
            className="absolute top-4 left-1/2 z-20 flex max-w-md -translate-x-1/2 items-start gap-2 rounded-[14px] bg-card px-3 py-2.5 text-[13px] shadow-island"
          >
            <WarningCircle className="mt-0.5 size-4 flex-none text-destructive" />
            <span>
              <span className="font-medium">Could not open or rebuild.</span>{' '}
              <span className="text-muted-foreground">
                Showing the last good face. See Validation.
              </span>
            </span>
          </div>
        ) : problems.length ? (
          <div
            role="alert"
            className="absolute bottom-6 left-1/2 max-w-lg -translate-x-1/2 rounded-[14px] bg-card px-4 py-3 text-[13px] shadow-island"
          >
            {problems.slice(0, 6).map((p) => (
              <p key={p} className="text-destructive">
                {p}
              </p>
            ))}
          </div>
        ) : null}

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-[20px] border-2 border-dashed border-ring/60 bg-background/60 text-sm font-medium">
            Drop a project folder or a .bin
          </div>
        ) : null}
      </main>
    </TooltipProvider>
  );
}
