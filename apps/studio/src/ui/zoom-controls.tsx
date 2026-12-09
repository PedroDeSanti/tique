import { CornersOut } from './icons';
import { Hint, IslandButton } from './island';
import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import type { ViewportControls } from './use-viewport';

const PRESET_ZOOMS = [1, 2, 3] as const;

const TOGGLE = 'h-9 min-w-9 rounded-[10px] data-[state=on]:bg-accent';

/** Fit, the preset zooms and the zoom readout of a viewport. */
export function ZoomControls({ controls }: { readonly controls: ViewportControls }) {
  const scale = controls.view?.scale ?? 1;
  const preset = PRESET_ZOOMS.find((zoom) => zoom === scale);
  return (
    <>
      <Hint label="Fit" shortcut="0">
        <IslandButton
          aria-label="Fit"
          aria-pressed={controls.fitted}
          className="data-[pressed=true]:bg-accent"
          data-pressed={controls.fitted}
          onClick={controls.fit}
        >
          <CornersOut />
        </IslandButton>
      </Hint>
      <ToggleGroup
        type="single"
        aria-label="Zoom"
        value={preset === undefined ? '' : String(preset)}
        onValueChange={(value) => {
          if (value) controls.zoomTo(Number(value));
        }}
        className="gap-0.5"
      >
        {PRESET_ZOOMS.map((zoom) => (
          <ToggleGroupItem
            key={zoom}
            value={String(zoom)}
            className={`${TOGGLE} font-mono text-[12px]`}
            aria-label={`${zoom}×`}
          >
            {zoom}×
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <span
        className="w-12 text-center font-mono text-[11px] text-muted-foreground tabular-nums"
        data-testid="zoom"
      >
        {Math.round(scale * 100)}%
      </span>
    </>
  );
}
