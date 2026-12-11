import { useEffect, useMemo, useState } from 'react';

import { galleryOf, tryEntry, type GalleryEntry, type TriedEntry } from '@/lib/gallery';
import { layerThumbnail, type Thumbnail } from '@/lib/thumbnails';
import type { WidgetKind } from '@/lib/widget-style';

import { addStyle } from './editing';
import { LayerThumbnail } from './layer-thumbnail';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './primitives/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip';
import { cn } from './primitives/utils';
import { useViewer } from './viewer';

const PREVIEW_SIDE = 120;

const NOT_ON_A_BAND_YET =
  "This kind of widget renders right in the band's firmware emulator but hasn't been installed on a real band yet.";

/** A quiet note on a style only the emulator has drawn, explained on hover. */
function UntestedNote() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2">
          Not yet tested on a band
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-56 text-xs">{NOT_ON_A_BAND_YET}</TooltipContent>
    </Tooltip>
  );
}

function useTriedEntry(entry: GalleryEntry, widget: WidgetKind): TriedEntry | undefined {
  const loaded = useViewer((s) => s.loaded);
  const [tried, setTried] = useState<TriedEntry>();
  useEffect(() => {
    let current = true;
    if (loaded?.project) {
      const revision = {
        project: loaded.project,
        face: loaded.face,
        faceBehind: loaded.faceBehind,
      };
      void tryEntry(entry, widget, revision).then((result) => {
        if (current) setTried(result);
      });
    }
    return () => {
      current = false;
    };
  }, [entry, widget, loaded]);
  return tried;
}

function StyleTile({
  entry,
  widget,
  onAdded,
}: {
  readonly entry: GalleryEntry;
  readonly widget: WidgetKind;
  readonly onAdded: () => void;
}) {
  const fonts = useViewer((s) => s.fonts);
  const tried = useTriedEntry(entry, widget);
  const [refusal, setRefusal] = useState<readonly string[]>([]);
  const [adding, setAdding] = useState(false);
  const trial = tried?.trial;
  const thumbnail = trial?.ok ? layerThumbnail(trial.face, false, fonts, trial.added) : null;
  const problems = trial && !trial.ok ? trial.problems : refusal;
  const add = async () => {
    if (!tried?.style || !trial?.ok) return;
    setAdding(true);
    setRefusal([]);
    const refused = await addStyle(widget, tried.style, trial);
    setAdding(false);
    if (refused.length > 0) setRefusal(refused);
    else onAdded();
  };
  return (
    <li>
      <button
        type="button"
        disabled={!trial?.ok || adding}
        onClick={() => void add()}
        className={cn(
          'flex w-full flex-col items-center gap-1.5 rounded-[12px] p-2 text-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed',
          problems.length > 0 && 'opacity-70'
        )}
      >
        <LayerThumbnailOrStatus thumbnail={thumbnail} status={tried ? undefined : 'Fetching…'} />
        <span className="text-[13px] font-medium">{entry.name}</span>
        {entry.proof === 'emulator' ? <UntestedNote /> : null}
        {problems.length > 0 ? (
          <span className="text-[11px] leading-snug text-destructive">{problems.join('; ')}</span>
        ) : null}
      </button>
    </li>
  );
}

function LayerThumbnailOrStatus({
  thumbnail,
  status,
}: {
  readonly thumbnail: Thumbnail | null;
  readonly status: string | undefined;
}) {
  if (status === undefined) return <LayerThumbnail thumbnail={thumbnail} side={PREVIEW_SIDE} />;
  return (
    <span
      className="grid place-items-center rounded-[8px] bg-black text-[12px] text-muted-foreground ring-1 ring-white/10"
      style={{ width: PREVIEW_SIDE, height: PREVIEW_SIDE }}
    >
      {status}
    </span>
  );
}

const STYLE_ORIGIN_LABELS: Readonly<Record<WidgetKind, string>> = {
  time: 'Digit sets from stock faces, fetched from the archive, and digits drawn from a dot font.',
  date: 'The day of the month in the ROM fonts this face binds.',
  weekday: 'The weekday name in the ROM fonts this face binds.',
  battery: 'A progress line, or the percentage in the ROM fonts this face binds.',
  steps: 'A progress line towards the goal, or the count in the ROM fonts this face binds.',
  calories: 'The count in the ROM fonts this face binds.',
  'heart rate': 'The beats per minute in the ROM fonts this face binds.',
};

/**
 * The styles the gallery has for `widget`, each previewed on the face; picking one adds it as a new
 * group and closes the gallery.
 */
export function StyleGallery({
  widget,
  onClose,
}: {
  readonly widget: WidgetKind | undefined;
  readonly onClose: () => void;
}) {
  const face = useViewer((s) => s.loaded?.face);
  const entries = useMemo(() => (widget && face ? galleryOf(widget, face) : []), [widget, face]);
  return (
    <Sheet
      open={widget !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="capitalize">Add {widget}</SheetTitle>
          <SheetDescription>{widget ? STYLE_ORIGIN_LABELS[widget] : null}</SheetDescription>
        </SheetHeader>
        {widget && entries.length === 0 ? (
          <p className="px-4 text-[13px] text-muted-foreground">
            This face has nothing to draw the {widget} with.
          </p>
        ) : null}
        <ul aria-label="Styles" className="grid grid-cols-3 gap-1 overflow-y-auto px-3 pb-4">
          {widget
            ? entries.map((entry) => (
                <StyleTile key={entry.name} entry={entry} widget={widget} onAdded={onClose} />
              ))
            : null}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
