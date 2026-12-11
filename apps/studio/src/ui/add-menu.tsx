import { useRef, useState, type ReactNode } from 'react';

import { WIDGETS, type WidgetKind } from '@/lib/widget-style';

import { addPicture, canAddOrRemoveIn } from './editing';
import {
  BatteryHigh,
  CalendarBlank,
  Clock,
  Fire,
  Footprints,
  Heartbeat,
  ImageSquare,
  Plus,
  TextAa,
} from './icons';
import { IslandButton } from './island';
import { takePickedFiles } from './open-files';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './primitives/dropdown-menu';
import { StyleGallery } from './style-gallery';
import { useViewer } from './viewer';

const WIDGET_ITEMS: Readonly<Record<WidgetKind, { label: string; icon: ReactNode }>> = {
  time: { label: 'Time', icon: <Clock /> },
  date: { label: 'Date', icon: <CalendarBlank /> },
  weekday: { label: 'Weekday', icon: <TextAa /> },
  battery: { label: 'Battery', icon: <BatteryHigh /> },
  steps: { label: 'Steps', icon: <Footprints /> },
  calories: { label: 'Calories', icon: <Fire /> },
  'heart rate': { label: 'Heart rate', icon: <Heartbeat /> },
};

/**
 * The menu that adds to the face: a picture picked from the disk, or a widget (the time, date,
 * battery…) from the gallery of styles. Its button says "Add" when `labelled`.
 */
export function AddMenu({
  className,
  labelled = false,
}: {
  readonly className?: string;
  readonly labelled?: boolean;
}) {
  const canAdd = useViewer(canAddOrRemoveIn);
  const [widget, setWidget] = useState<WidgetKind>();
  const pictureInput = useRef<HTMLInputElement>(null);
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild disabled={!canAdd}>
          <IslandButton
            aria-label="Add"
            variant={labelled ? 'secondary' : 'ghost'}
            className={className}
          >
            <Plus />
            {labelled ? 'Add' : null}
          </IslandButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="rounded-[12px]">
          <DropdownMenuItem onSelect={() => pictureInput.current?.click()}>
            <ImageSquare />
            Picture…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {WIDGETS.map((kind) => (
            <DropdownMenuItem key={kind} onSelect={() => setWidget(kind)}>
              {WIDGET_ITEMS[kind].icon}
              {WIDGET_ITEMS[kind].label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={pictureInput}
        type="file"
        accept="image/png"
        hidden
        onChange={(event) => {
          const [file] = takePickedFiles(event.target);
          if (file) void addPicture(file);
        }}
      />
      <StyleGallery widget={widget} onClose={() => setWidget(undefined)} />
    </>
  );
}
