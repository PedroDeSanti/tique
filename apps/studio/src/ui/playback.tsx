import { animationFrame } from '@fit3/render';

import { leadAnimation } from '@/lib/layers';
import type { Zoom } from '@/lib/viewer-store';

import { useShownStyle } from './hooks';
import {
  FrameCorners,
  GridFour,
  Moon,
  Pause,
  Play,
  Selection,
  SkipBack,
  SkipForward,
} from './icons';
import { Hint, Island, IslandButton, IslandSeparator } from './island';
import { Toggle } from './primitives/toggle';
import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import { stepFrames, viewer, useViewer } from './viewer';

const ZOOMS: readonly Zoom[] = [1, 2, 3];

const TOGGLE = 'h-9 min-w-9 rounded-[10px] data-[state=on]:bg-accent';

/** The bottom island: animation transport, zoom, corner mask, active area, pixel grid and AOD. */
export function Playback() {
  const preview = useViewer((s) => s.preview);
  const view = useViewer((s) => s.view);
  const lead = leadAnimation(useShownStyle());
  const s = viewer.getState();
  return (
    <Island>
      <Hint label="Previous frame" shortcut="←">
        <IslandButton aria-label="Previous frame" disabled={!lead} onClick={() => stepFrames(-1)}>
          <SkipBack />
        </IslandButton>
      </Hint>
      <Hint label={preview.playing ? 'Pause' : 'Play'} shortcut="Space">
        <IslandButton
          aria-label={preview.playing ? 'Pause' : 'Play'}
          disabled={!lead}
          onClick={() => s.setPreview({ playing: !preview.playing })}
        >
          {preview.playing ? <Pause /> : <Play />}
        </IslandButton>
      </Hint>
      <Hint label="Next frame" shortcut="→">
        <IslandButton aria-label="Next frame" disabled={!lead} onClick={() => stepFrames(1)}>
          <SkipForward />
        </IslandButton>
      </Hint>
      <span
        className="w-32 px-1 text-center whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums"
        data-testid="frame"
      >
        {lead
          ? `${animationFrame(lead, preview) + 1}/${lead.frames.length} · ${Math.round(1000 / lead.periodMs)} fps`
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
      <Hint label="Active-area outline" shortcut="O">
        <Toggle
          className={TOGGLE}
          aria-label="Active area"
          pressed={view.activeArea}
          onPressedChange={(activeArea) => s.setView({ activeArea })}
        >
          <FrameCorners />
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
