import { filledPanel } from '@fit3/project';
import { useState } from 'react';

import { ditheredToRgb565 } from '@/lib/dither';
import { soleIndex } from '@/lib/groups';
import { pngFile } from '@/lib/png';
import type { ViewerState } from '@/lib/viewer-store';

import { listShownIn, replaceSelectedPictures } from './editing';
import { PaintBucket } from './icons';
import { IslandButton } from './island';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { Popover, PopoverContent, PopoverTrigger } from './primitives/popover';
import { Switch } from './primitives/switch';
import { useViewer } from './viewer';

const BLACK = '#000000';

const isBackgroundSelected = (state: ViewerState) =>
  listShownIn(state) === 'style' &&
  soleIndex(state.view.selected) === 0 &&
  state.loaded?.project?.style[0]?.kind === 'image';

async function fillSelected(top: string, bottom: string): Promise<void> {
  const panel = filledPanel(top, bottom);
  const picture = top === bottom ? panel : ditheredToRgb565(panel);
  await replaceSelectedPictures([await pngFile('background.png', picture)]);
}

function ColourField({
  id,
  label,
  value,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="color"
        className="h-8 w-14 cursor-pointer p-1"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/**
 * For the background layer: fills it with one colour or a gradient from top to bottom, made into
 * a picture in the browser. A picture of one's own goes through Replace, as for any layer.
 */
export function BackgroundFill() {
  const isBackground = useViewer(isBackgroundSelected);
  const [open, setOpen] = useState(false);
  const [gradient, setGradient] = useState(false);
  const [top, setTop] = useState(BLACK);
  const [bottom, setBottom] = useState(BLACK);
  if (!isBackground) return null;
  const fill = () => {
    setOpen(false);
    void fillSelected(top, gradient ? bottom : top);
  };
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 text-[13px] font-medium text-muted-foreground">Fill</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <IslandButton variant="outline" className="h-8 max-md:h-10">
            <PaintBucket />
            Colour
          </IslandButton>
        </PopoverTrigger>
        <PopoverContent align="start" className="grid w-56 gap-3 p-3">
          <ColourField
            id="fill-top"
            label={gradient ? 'Top' : 'Colour'}
            value={top}
            onChange={setTop}
          />
          {gradient ? (
            <ColourField id="fill-bottom" label="Bottom" value={bottom} onChange={setBottom} />
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="fill-gradient">Gradient</Label>
            <Switch id="fill-gradient" checked={gradient} onCheckedChange={setGradient} />
          </div>
          <IslandButton variant="default" className="h-8" onClick={fill}>
            Fill
          </IslandButton>
        </PopoverContent>
      </Popover>
    </div>
  );
}
