import type { ReactNode } from 'react';

import { clockOf, type PreviewValues } from '@/lib/viewer-store';

import { useNow } from './hooks';
import {
  BatteryHigh,
  Broadcast,
  Clock,
  Fire,
  FlagCheckered,
  Footprints,
  Heartbeat,
  Moon,
} from './icons';
import { Panel, PanelHeading } from './island';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { Slider } from './primitives/slider';
import { Switch } from './primitives/switch';
import { viewer, useViewer } from './viewer';

/** A labelled slider with its value. */
function ValueSlider({
  icon,
  label,
  value,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly step?: number;
  readonly unit?: string;
  readonly onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-2 px-3 py-2">
      <div className="flex items-center justify-between text-[13px]">
        <span className="flex items-center gap-1.5 text-muted-foreground [&_svg]:size-3.5">
          {icon}
          {label}
        </span>
        <span className="font-mono text-[12px] tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        max={max}
        step={step}
        onValueChange={([v]) => onChange(v ?? 0)}
      />
    </div>
  );
}

const SLIDERS: readonly {
  key: keyof PreviewValues;
  label: string;
  icon: ReactNode;
  max: number;
  step?: number;
  unit?: string;
}[] = [
  { key: 'hr', label: 'Heart rate', icon: <Heartbeat />, max: 220, unit: ' bpm' },
  { key: 'steps', label: 'Steps', icon: <Footprints />, max: 30000, step: 10 },
  { key: 'stepsGoal', label: 'Steps goal', icon: <FlagCheckered />, max: 20000, step: 100 },
  { key: 'battery', label: 'Battery', icon: <BatteryHigh />, max: 100, unit: ' %' },
  { key: 'kcal', label: 'Calories', icon: <Fire />, max: 3000, step: 5, unit: ' kcal' },
];

/** The preview inputs: time and date (or live), the AOD, and the values the face reads. */
export function PreviewPanel({ className }: { readonly className?: string }) {
  const preview = useViewer((s) => s.preview);
  const now = useNow(preview.live);
  const set = viewer.getState().setPreview;
  const shown = preview.live
    ? clockOf(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds())
    : clockOf(preview.seconds);
  return (
    <Panel className={className} aria-label="Preview">
      <PanelHeading
        aside={
          <span className="font-mono text-[12px] text-foreground tabular-nums" data-testid="clock">
            {shown}
          </span>
        }
      >
        <Clock /> Time
      </PanelHeading>
      <div className="grid gap-3 px-3 pb-3">
        <Slider
          aria-label="Time of day"
          disabled={preview.live}
          value={[preview.seconds]}
          max={86399}
          step={60}
          onValueChange={([v]) => set({ seconds: v ?? 0 })}
        />
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="Date"
            disabled={preview.live}
            value={preview.date}
            onChange={(e) => e.target.value && set({ date: e.target.value })}
            className="h-8 flex-1 font-mono text-[12px] [color-scheme:dark]"
          />
          <Input
            type="time"
            step={1}
            aria-label="Time"
            disabled={preview.live}
            value={clockOf(preview.seconds)}
            onChange={(e) => {
              const [h = 0, m = 0, s = 0] = e.target.value.split(':').map(Number);
              set({ seconds: h * 3600 + m * 60 + s });
            }}
            className="h-8 w-[7.5rem] font-mono text-[12px] [color-scheme:dark]"
          />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="live" className="flex items-center gap-1.5 text-muted-foreground">
            <Broadcast className="size-3.5" /> Live clock
          </Label>
          <Switch id="live" checked={preview.live} onCheckedChange={(live) => set({ live })} />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="aod" className="flex items-center gap-1.5 text-muted-foreground">
            <Moon className="size-3.5" /> Always-on display
          </Label>
          <Switch id="aod" checked={preview.aod} onCheckedChange={(aod) => set({ aod })} />
        </div>
      </div>
      <div className="border-t py-1">
        {SLIDERS.map((s) => (
          <ValueSlider
            key={s.key}
            icon={s.icon}
            label={s.label}
            value={preview.values[s.key]}
            max={s.max}
            step={s.step ?? 1}
            unit={s.unit ?? ''}
            onChange={(v) => viewer.getState().setValues({ [s.key]: v })}
          />
        ))}
      </div>
    </Panel>
  );
}
