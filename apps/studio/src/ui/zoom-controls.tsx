import { CornersOut } from './icons';
import { Hint, IslandButton } from './island';
import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import type { ViewportControls } from './use-viewport';

const TOGGLE = 'h-9 min-w-9 rounded-[10px] data-[state=on]:bg-accent max-md:h-11 max-md:min-w-11';

const PRESET_ZOOMS = [1, 2, 3] as const;

/** The button that fits the content again, pressed while the view follows the fit. */
export function FitButton({ controls }: { readonly controls: ViewportControls }) {
  return (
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
  );
}

/** The zoom as a whole percentage. */
export function ZoomReadout({ controls }: { readonly controls: ViewportControls }) {
  return (
    <span
      className="w-12 text-center font-mono text-[11px] text-muted-foreground tabular-nums"
      data-testid="zoom"
    >
      {Math.round((controls.view?.scale ?? 1) * 100)}%
    </span>
  );
}

/** The 1×, 2× and 3× zooms, the one in force pressed. */
export function PresetZooms({ controls }: { readonly controls: ViewportControls }) {
  const preset = PRESET_ZOOMS.find((zoom) => zoom === controls.view?.scale);
  return (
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
  );
}

/** Fit, the preset zooms and the zoom readout of a viewport. */
export function ZoomControls({ controls }: { readonly controls: ViewportControls }) {
  return (
    <>
      <FitButton controls={controls} />
      <PresetZooms controls={controls} />
      <ZoomReadout controls={controls} />
    </>
  );
}
