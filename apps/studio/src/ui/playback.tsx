import { animationFrames } from '@/lib/layers';
import { shownStyle, type Zoom } from '@/lib/viewer-store';

import { useFps } from './hooks';
import { GridFour, Moon, Pause, Play, Selection, SkipBack, SkipForward } from './icons';
import { Hint, Island, IslandButton, IslandSeparator } from './island';
import { Toggle } from './primitives/toggle';
import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import { viewer, useViewer } from './viewer';

const ZOOMS: readonly Zoom[] = [1, 2, 3];

const TOGGLE = 'h-9 min-w-9 rounded-[10px] data-[state=on]:bg-accent';

/** The bottom island: animation transport, zoom, corner mask, pixel grid and AOD. */
export function Playback() {
  const preview = useViewer((s) => s.preview);
  const view = useViewer((s) => s.view);
  const face = useViewer((s) => s.loaded?.face);
  const fps = useFps();
  const frames = face ? animationFrames(shownStyle(face, preview)) : 0;
  const s = viewer.getState();
  return (
    <Island>
      <Hint label="Previous frame" shortcut="←">
        <IslandButton aria-label="Previous frame" disabled={!frames} onClick={() => s.step(-1)}>
          <SkipBack />
        </IslandButton>
      </Hint>
      <Hint label={preview.playing ? 'Pause' : 'Play'} shortcut="Space">
        <IslandButton
          aria-label={preview.playing ? 'Pause' : 'Play'}
          disabled={!frames}
          onClick={() => s.setPreview({ playing: !preview.playing })}
        >
          {preview.playing ? <Pause /> : <Play />}
        </IslandButton>
      </Hint>
      <Hint label="Next frame" shortcut="→">
        <IslandButton aria-label="Next frame" disabled={!frames} onClick={() => s.step(1)}>
          <SkipForward />
        </IslandButton>
      </Hint>
      <span
        className="w-32 px-1 text-center whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums"
        data-testid="frame"
      >
        {frames
          ? `${(preview.frame % frames) + 1}/${frames} · ${fps ? Math.round(fps) : 0} fps`
          : 'no animation'}
      </span>
      <IslandSeparator />
      <ToggleGroup
        type="single"
        aria-label="Zoom"
        value={String(view.zoom)}
        onValueChange={(v) => {
          const zoom = ZOOMS.find((z) => String(z) === v);
          if (zoom) s.setView({ zoom });
        }}
        className="gap-0.5"
      >
        {ZOOMS.map((z) => (
          <ToggleGroupItem
            key={z}
            value={String(z)}
            className={`${TOGGLE} font-mono text-[12px]`}
            aria-label={`${z}×`}
          >
            {z}×
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <IslandSeparator />
      <Hint label="Rounded-corner mask" shortcut="M">
        <Toggle
          className={TOGGLE}
          aria-label="Corner mask"
          pressed={view.mask}
          onPressedChange={(mask) => s.setView({ mask })}
        >
          <Selection />
        </Toggle>
      </Hint>
      <Hint label="Pixel grid at 3×" shortcut="G">
        <Toggle
          className={TOGGLE}
          aria-label="Pixel grid"
          pressed={view.grid}
          onPressedChange={(grid) => s.setView({ grid })}
        >
          <GridFour />
        </Toggle>
      </Hint>
      <Hint label="Always-on display" shortcut="A">
        <Toggle
          className={TOGGLE}
          aria-label="AOD"
          pressed={preview.aod}
          onPressedChange={(aod) => s.setPreview({ aod })}
        >
          <Moon />
        </Toggle>
      </Hint>
    </Island>
  );
}
