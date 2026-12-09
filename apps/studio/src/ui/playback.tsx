import { animationFrame } from '@fit3/render';

import { leadAnimation } from '@/lib/layers';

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
import { Hint, Island, IslandButton, IslandSeparator, IslandToggle } from './island';
import type { ViewportControls } from './use-viewport';
import { stepFrames, viewer, useViewer } from './viewer';
import { ZoomControls } from './zoom-controls';

/** The animation transport: previous frame, play or pause, next frame and the frame count. */
export function Transport() {
  const preview = useViewer((s) => s.preview);
  const lead = leadAnimation(useShownStyle());
  return (
    <>
      <Hint label="Previous frame" shortcut="←">
        <IslandButton aria-label="Previous frame" disabled={!lead} onClick={() => stepFrames(-1)}>
          <SkipBack />
        </IslandButton>
      </Hint>
      <Hint label={preview.playing ? 'Pause' : 'Play'} shortcut="Space">
        <IslandButton
          aria-label={preview.playing ? 'Pause' : 'Play'}
          disabled={!lead}
          onClick={() => viewer.getState().setPreview({ playing: !preview.playing })}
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
        className="w-32 px-1 text-center whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums max-md:w-auto"
        data-testid="frame"
      >
        {lead ? `${animationFrame(lead, preview) + 1}/${lead.frames.length}` : 'no animation'}
        {lead ? (
          <span className="max-md:hidden"> · {Math.round(1000 / lead.periodMs)} fps</span>
        ) : null}
      </span>
    </>
  );
}

/** The corner mask, active area, pixel grid and AOD toggles. */
export function ViewToggles() {
  const view = useViewer((s) => s.view);
  const aod = useViewer((s) => s.preview.aod);
  const s = viewer.getState();
  return (
    <>
      <Hint label="Rounded-corner mask" shortcut="M">
        <IslandToggle
          aria-label="Corner mask"
          pressed={view.mask}
          onPressedChange={(mask) => s.setView({ mask })}
        >
          <Selection />
        </IslandToggle>
      </Hint>
      <Hint label="Active-area outline" shortcut="O">
        <IslandToggle
          aria-label="Active area"
          pressed={view.activeArea}
          onPressedChange={(activeArea) => s.setView({ activeArea })}
        >
          <FrameCorners />
        </IslandToggle>
      </Hint>
      <Hint label="Pixel grid from 600%" shortcut="G">
        <IslandToggle
          aria-label="Pixel grid"
          pressed={view.grid}
          onPressedChange={(grid) => s.setView({ grid })}
        >
          <GridFour />
        </IslandToggle>
      </Hint>
      <Hint label="Always-on display" shortcut="A">
        <IslandToggle
          aria-label="AOD"
          pressed={aod}
          onPressedChange={(on) => s.setPreview({ aod: on })}
        >
          <Moon />
        </IslandToggle>
      </Hint>
    </>
  );
}

/** The desktop's bottom island: the transport, the zoom and the view toggles. */
export function Playback({ viewport }: { readonly viewport: ViewportControls }) {
  return (
    <Island>
      <Transport />
      <IslandSeparator />
      <ZoomControls controls={viewport} />
      <IslandSeparator />
      <ViewToggles />
    </Island>
  );
}
