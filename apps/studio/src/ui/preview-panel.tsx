import type { ReactNode } from 'react';

import type { PreviewValues } from '@/lib/viewer-store';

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
import { DatePicker } from './date-picker';
import { Hint, Panel, PanelHeading } from './island';
import { Label } from './primitives/label';
import { Slider } from './primitives/slider';
import { Switch } from './primitives/switch';
import { TimeField } from './time-field';
import { viewer, useViewer } from './viewer';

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
export function PreviewPanel({
  className,
  clock,
}: {
  readonly className?: string;
  readonly clock: string;
}) {
  const preview = useViewer((s) => s.preview);
  const set = viewer.getState().setPreview;
  return (
    <Panel className={className} aria-label="Preview">
      <PanelHeading
        aside={
          <span className="font-mono text-[12px] text-foreground tabular-nums" data-testid="clock">
            {clock}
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
          <DatePicker
            day={preview.date}
            disabled={preview.live}
            onChange={(date) => set({ date })}
            className="h-8 flex-1 text-[12px] max-md:h-11"
          />
          <TimeField
            seconds={preview.seconds}
            disabled={preview.live}
            onChange={(seconds) => set({ seconds })}
            className="h-8 w-[6.5rem] text-[12px] max-md:h-11"
          />
        </div>
        <div className="flex items-center justify-between max-md:min-h-11">
          <Label htmlFor="live" className="flex items-center gap-1.5 text-muted-foreground">
            <Broadcast className="size-3.5" /> Live clock
          </Label>
          <Switch id="live" checked={preview.live} onCheckedChange={(live) => set({ live })} />
        </div>
        <div className="flex items-center justify-between max-md:min-h-11">
          <Label htmlFor="aod" className="flex items-center gap-1.5 text-muted-foreground">
            <Moon className="size-3.5" /> Always-on display
          </Label>
          <Hint label="Always-on display" shortcut="A" side="left">
            <Switch id="aod" checked={preview.aod} onCheckedChange={(aod) => set({ aod })} />
          </Hint>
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
