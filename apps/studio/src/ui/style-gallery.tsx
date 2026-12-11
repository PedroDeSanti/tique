import type { Project } from '@fit3/project';
import { useEffect, useMemo, useState } from 'react';

import {
  galleryOf,
  stockTimeEntry,
  tryEntry,
  type GalleryEntry,
  type TriedEntry,
} from '@/lib/gallery';
import { fetchStockTimes, timeSources, type StockTime } from '@/lib/stock';
import { layerThumbnail, type Thumbnail } from '@/lib/thumbnails';
import type { WidgetKind } from '@/lib/widget-style';

import { ArchiveImage } from './archive-image';
import { addStyle } from './editing';
import { LayerThumbnail } from './layer-thumbnail';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './primitives/sheet';
import { Toggle } from './primitives/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip';
import { cn } from './primitives/utils';
import { useViewer, viewer } from './viewer';

const PREVIEW_SIDE = 120;
const PREVIEW_PADDING = 10;
const PICTURE_SIDE = PREVIEW_SIDE - 2 * PREVIEW_PADDING;

const TILE =
  'flex w-full flex-col items-center gap-1.5 rounded-[12px] p-2 text-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed';

const NOT_ON_A_BAND_YET =
  "This kind of widget renders right in the band's firmware emulator but hasn't been installed on a real band yet.";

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

/** An entry tried on the face, and the project on screen it was tried on. */
interface TriedOn {
  readonly tried: TriedEntry;
  readonly from: Project;
}

function useTriedEntry(
  entry: GalleryEntry,
  widget: WidgetKind,
  replacing: readonly number[]
): TriedOn | undefined {
  const loaded = useViewer((s) => s.loaded);
  const [tried, setTried] = useState<TriedOn>();
  useEffect(() => {
    let current = true;
    const from = loaded?.project;
    if (loaded && from) {
      const revision = { project: from, face: loaded.face, faceBehind: loaded.faceBehind };
      void tryEntry(entry, widget, revision, replacing).then((result) => {
        if (current) setTried({ tried: result, from });
      });
    }
    return () => {
      current = false;
    };
  }, [entry, widget, loaded, replacing]);
  return tried;
}

function StyleTile({
  entry,
  widget,
  replacing,
  onAdded,
}: {
  readonly entry: GalleryEntry;
  readonly widget: WidgetKind;
  readonly replacing: readonly number[];
  readonly onAdded: () => void;
}) {
  const fonts = useViewer((s) => s.fonts);
  const triedOn = useTriedEntry(entry, widget, replacing);
  const tried = triedOn?.tried;
  const [refusal, setRefusal] = useState<readonly string[]>([]);
  const [adding, setAdding] = useState(false);
  const trial = tried?.trial;
  const thumbnail = trial?.ok ? layerThumbnail(trial.face, false, fonts, trial.added) : null;
  const problems = trial && !trial.ok ? trial.problems : refusal;
  const add = async () => {
    if (!triedOn || !tried?.style || !trial?.ok) return;
    setAdding(true);
    setRefusal([]);
    const refused = await addStyle(widget, tried.style, trial, triedOn.from);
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
        className={cn(TILE, problems.length > 0 && 'opacity-70')}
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

/**
 * Adds `entry` to the face on screen, in its place or instead of the layers at `replacing`; gives
 * back why not.
 */
async function addEntry(
  entry: GalleryEntry,
  widget: WidgetKind,
  replacing: readonly number[]
): Promise<readonly string[]> {
  const { loaded } = viewer.getState();
  const from = loaded?.project;
  if (!loaded || !from) return ['no face is open'];
  const revision = { project: from, face: loaded.face, faceBehind: loaded.faceBehind };
  const { style, trial } = await tryEntry(entry, widget, revision, replacing);
  if (!trial.ok) return trial.problems;
  if (!style) return [`${entry.name} could not be loaded`];
  return addStyle(widget, style, trial, from);
}

/**
 * A stock face's time, shown by the archive's picture of it and fetched only once it is picked; a
 * face that draws its time in several looks offers them as colour swatches under it.
 */
function StockTimeTile({
  face,
  widget,
  replacing,
  onAdded,
}: {
  readonly face: StockTime;
  readonly widget: WidgetKind;
  readonly replacing: readonly number[];
  readonly onAdded: () => void;
}) {
  const [chosen, setChosen] = useState(0);
  const [adding, setAdding] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const look = face.looks[chosen] ?? face.looks[0];
  if (!look) return null;
  const add = async () => {
    setAdding(true);
    setProblems([]);
    const refused = await addEntry(stockTimeEntry(face, look), widget, replacing);
    setAdding(false);
    if (refused.length > 0) setProblems(refused);
    else onAdded();
  };
  const choose = (i: number) => {
    setChosen(i);
    setProblems([]);
  };
  return (
    <li className="flex flex-col items-center">
      <button
        type="button"
        disabled={adding}
        onClick={() => void add()}
        className={cn(TILE, problems.length > 0 && 'opacity-70')}
      >
        <span
          className="grid place-items-center overflow-hidden rounded-[8px] bg-black text-[12px] text-muted-foreground ring-1 ring-white/10"
          style={{ width: PREVIEW_SIDE, height: PREVIEW_SIDE, padding: PREVIEW_PADDING }}
        >
          {adding ? (
            'Fetching…'
          ) : (
            <ArchiveImage
              key={look.style}
              sources={timeSources(face.id, look.style)}
              className="object-contain"
              style={{ maxWidth: PICTURE_SIDE, maxHeight: PICTURE_SIDE }}
            />
          )}
        </span>
        <span className="text-[13px] font-medium">{face.name}</span>
        {problems.length > 0 ? (
          <span className="text-[11px] leading-snug text-destructive">{problems.join('; ')}</span>
        ) : null}
      </button>
      {face.looks.length > 1 ? (
        <fieldset
          aria-label={`${face.name} colours`}
          className="flex flex-wrap justify-center gap-0.5"
        >
          {face.looks.map((other, i) => (
            <Toggle
              key={other.style}
              size="sm"
              pressed={i === chosen}
              onPressedChange={() => choose(i)}
              aria-label={`${face.name}, colour ${i + 1}`}
              className="h-6 min-w-6 rounded-full p-1"
            >
              <span
                className="size-3.5 rounded-full ring-1 ring-white/30"
                style={{ backgroundColor: other.colour }}
              />
            </Toggle>
          ))}
        </fieldset>
      ) : null}
    </li>
  );
}

const SAMSUNG_DIGITS_UNREACHABLE =
  "Samsung's digits could not be fetched, so only the dot font is offered.";

/** The stock faces whose time the gallery offers, fetched when the time gallery opens. */
function useStockTimes(widget: WidgetKind | undefined): readonly StockTime[] | string {
  const [times, setTimes] = useState<readonly StockTime[] | string>([]);
  const wanted = widget === 'time';
  useEffect(() => {
    let current = true;
    if (wanted)
      fetchStockTimes().then(
        (fetched) => {
          if (current) setTimes(fetched);
        },
        () => {
          if (current) setTimes(SAMSUNG_DIGITS_UNREACHABLE);
        }
      );
    return () => {
      current = false;
    };
  }, [wanted]);
  return wanted ? times : [];
}

function LayerThumbnailOrStatus({
  thumbnail,
  status,
}: {
  readonly thumbnail: Thumbnail | null;
  readonly status: string | undefined;
}) {
  if (status === undefined)
    return <LayerThumbnail thumbnail={thumbnail} side={PREVIEW_SIDE} padding={PREVIEW_PADDING} />;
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
  time: "Digits from Samsung's own faces, and digits drawn in a dot font.",
  date: "The day of the month, in the band's built-in fonts.",
  weekday: "The weekday name, in the band's built-in fonts.",
  battery: "A progress line, or the percentage in the band's built-in fonts.",
  steps: "A progress line towards the goal, or the count in the band's built-in fonts.",
  calories: "The count, in the band's built-in fonts.",
  'heart rate': "The beats per minute, in the band's built-in fonts.",
};

const NO_LAYERS: readonly number[] = [];

/**
 * The styles the gallery has for `widget`, each previewed on the face; picking one adds it as a new
 * group, or draws the layers at `replacing` in it in their place, and closes the gallery.
 */
export function StyleGallery({
  widget,
  replacing = NO_LAYERS,
  onClose,
}: {
  readonly widget: WidgetKind | undefined;
  readonly replacing?: readonly number[];
  readonly onClose: () => void;
}) {
  const face = useViewer((s) => s.loaded?.face);
  const entries = useMemo(() => (widget && face ? galleryOf(widget, face) : []), [widget, face]);
  const stockTimes = useStockTimes(widget);
  const title = replacing.length > 0 ? `Change ${widget} style` : `Add ${widget}`;
  return (
    <Sheet
      open={widget !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader className="pr-12">
          <SheetTitle className="first-letter:uppercase">{title}</SheetTitle>
          <SheetDescription>{widget ? STYLE_ORIGIN_LABELS[widget] : null}</SheetDescription>
        </SheetHeader>
        {typeof stockTimes === 'string' ? (
          <p className="px-4 text-[13px] text-muted-foreground">{stockTimes}</p>
        ) : null}
        {widget && entries.length === 0 ? (
          <p className="px-4 text-[13px] text-muted-foreground">
            This face has nothing to draw the {widget} with.
          </p>
        ) : null}
        <ul aria-label="Styles" className="grid grid-cols-3 gap-1 overflow-y-auto px-3 pb-4">
          {widget && Array.isArray(stockTimes)
            ? stockTimes.map((stockFace) => (
                <StockTimeTile
                  key={stockFace.id}
                  face={stockFace}
                  widget={widget}
                  replacing={replacing}
                  onAdded={onClose}
                />
              ))
            : null}
          {widget
            ? entries.map((entry) => (
                <StyleTile
                  key={entry.name}
                  entry={entry}
                  widget={widget}
                  replacing={replacing}
                  onAdded={onClose}
                />
              ))
            : null}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
