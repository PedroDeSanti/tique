import { errorMessage } from '@fit3/format';
import type { Project } from '@fit3/project';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Revision } from '@/lib/edit';
import {
  galleryOf,
  stockTimeEntry,
  tryEntry,
  type GalleryEntry,
  type TriedEntry,
} from '@/lib/gallery';
import { fetchStockTimes, timeSources, type StockTime } from '@/lib/stock';
import { TEXT_COLOURS, WHITE } from '@/lib/text-styles';
import { layerThumbnail } from '@/lib/thumbnails';
import { revisionOf } from '@/lib/viewer-store';
import type { Proof, WidgetKind } from '@/lib/widget-style';

import { ArchiveImage } from './archive-image';
import { ColourSwatches } from './colour-swatches';
import { addStyle } from './editing';
import { LayerThumbnail } from './layer-thumbnail';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './primitives/sheet';
import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip';
import { cn } from './primitives/utils';
import { useViewer } from './viewer';

const PREVIEW_SIDE = 120;
const PREVIEW_PADDING = 10;
const PICTURE_SIDE = PREVIEW_SIDE - 2 * PREVIEW_PADDING;

const TILE =
  'flex w-full flex-col items-center gap-1.5 rounded-[12px] p-2 text-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed';

const PREVIEW_BOX =
  'grid place-items-center overflow-hidden rounded-[8px] bg-black text-[12px] text-muted-foreground ring-1 ring-white/10';

const NOT_ON_A_BAND_YET =
  "This kind of widget renders right in the band's firmware emulator but hasn't been installed on a real band yet.";

const NO_PROBLEMS: readonly string[] = [];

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

/** A tile's black preview square, holding a picture or what is happening instead. */
function PreviewBox({ children }: { readonly children: ReactNode }) {
  return (
    <span
      className={PREVIEW_BOX}
      style={{ width: PREVIEW_SIDE, height: PREVIEW_SIDE, padding: PREVIEW_PADDING }}
    >
      {children}
    </span>
  );
}

/** Adds a style, unless the gallery has `closed` by then; gives back why not. */
type Add = (closed: AbortSignal) => Promise<readonly string[]>;

/** Makes `add`, one at a time, and closes the gallery once it is made; gives back why not. */
type AddOnce = (add: Add) => Promise<readonly string[]>;

/**
 * A style of the gallery: its `preview`, its name, and why it cannot be added. Picking it runs
 * `add`, which gives back why not; with no `add` it cannot be picked.
 */
function StyleTile({
  name,
  proof,
  preview,
  problems = NO_PROBLEMS,
  disabled,
  add,
}: {
  readonly name: string;
  readonly proof: Proof;
  readonly preview: ReactNode;
  readonly problems?: readonly string[];
  readonly disabled: boolean;
  readonly add: (() => Promise<readonly string[]>) | undefined;
}) {
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<readonly string[]>([]);
  const shownProblems = [...problems, ...refusal];
  const pick = async () => {
    if (!add) return;
    setAdding(true);
    setRefusal([]);
    const refused = await add();
    setAdding(false);
    setRefusal(refused);
  };
  return (
    <button
      type="button"
      disabled={disabled || !add}
      onClick={() => void pick()}
      className={cn(TILE, shownProblems.length > 0 && 'opacity-70')}
    >
      {adding ? <PreviewBox>Adding…</PreviewBox> : preview}
      <span className="text-[13px] font-medium">{name}</span>
      {proof === 'emulator' ? <UntestedNote /> : null}
      {shownProblems.length > 0 ? (
        <span className="text-[11px] leading-snug text-destructive">
          {shownProblems.join('; ')}
        </span>
      ) : null}
    </button>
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
  revision: Revision,
  replacing: readonly number[]
): TriedOn | undefined {
  const [tried, setTried] = useState<TriedOn>();
  useEffect(() => {
    let current = true;
    void tryEntry(entry, widget, revision, replacing).then((result) => {
      if (current) setTried({ tried: result, from: revision.project });
    });
    return () => {
      current = false;
    };
  }, [entry, widget, revision, replacing]);
  return tried;
}

/** Where a gallery tile is shown and what it adds to. */
interface TileProps {
  readonly widget: WidgetKind;
  readonly revision: Revision;
  readonly replacing: readonly number[];
  readonly disabled: boolean;
  readonly addOnce: AddOnce;
}

/** A style ready at once, previewed on the face it would be added to. */
function EntryTile({
  entry,
  widget,
  revision,
  replacing,
  disabled,
  addOnce,
}: TileProps & {
  readonly entry: GalleryEntry;
}) {
  const fonts = useViewer((s) => s.fonts);
  const triedOn = useTriedEntry(entry, widget, revision, replacing);
  const tried = triedOn?.tried;
  const preview = tried ? (
    <LayerThumbnail
      thumbnail={tried.ok ? layerThumbnail(tried.face, false, fonts, tried.added) : null}
      side={PREVIEW_SIDE}
      padding={PREVIEW_PADDING}
    />
  ) : (
    <PreviewBox>Fetching…</PreviewBox>
  );
  const add =
    triedOn && tried?.ok
      ? () => addOnce(() => addStyle(widget, tried.style, tried, triedOn.from))
      : undefined;
  return (
    <li>
      <StyleTile
        name={entry.name}
        proof={entry.proof}
        preview={preview}
        problems={tried && !tried.ok ? tried.problems : NO_PROBLEMS}
        disabled={disabled}
        add={add}
      />
    </li>
  );
}

/**
 * Adds `entry` to the face of `revision`, in its place or instead of the layers at `replacing`,
 * unless the gallery has `closed` by the time it is loaded; gives back why not.
 */
async function addEntry(
  entry: GalleryEntry,
  widget: WidgetKind,
  revision: Revision,
  replacing: readonly number[],
  closed: AbortSignal
): Promise<readonly string[]> {
  const tried = await tryEntry(entry, widget, revision, replacing);
  if (!tried.ok) return tried.problems;
  if (closed.aborted) return NO_PROBLEMS;
  return addStyle(widget, tried.style, tried, revision.project);
}

/**
 * A stock face's time, shown by the archive's picture of it and fetched only once it is picked; a
 * face that draws its time in several looks offers them as colour swatches under it.
 */
function StockTimeTile({
  face,
  widget,
  revision,
  replacing,
  disabled,
  addOnce,
}: TileProps & {
  readonly face: StockTime;
}) {
  const [look, setLook] = useState(face.looks[0]);
  const choose = (style: string) =>
    setLook(face.looks.find((other) => String(other.style) === style) ?? look);
  const entry = stockTimeEntry(face, look);
  return (
    <li className="flex flex-col items-center">
      <StyleTile
        name={face.name}
        proof={entry.proof}
        preview={
          <PreviewBox>
            <ArchiveImage
              sources={timeSources(face.id, look.style)}
              className="object-contain"
              style={{ maxWidth: PICTURE_SIDE, maxHeight: PICTURE_SIDE }}
            />
          </PreviewBox>
        }
        disabled={disabled}
        add={() => addOnce((closed) => addEntry(entry, widget, revision, replacing, closed))}
      />
      {face.looks.length > 1 ? (
        <ToggleGroup
          type="single"
          size="sm"
          value={String(look.style)}
          onValueChange={choose}
          aria-label={`${face.name} colours`}
          className="flex-wrap justify-center gap-0.5"
        >
          {face.looks.map((other, i) => (
            <ToggleGroupItem
              key={other.style}
              value={String(other.style)}
              aria-label={`${face.name}, colour ${i + 1}`}
              className="h-6 min-w-6 flex-none rounded-full p-1 first:rounded-full last:rounded-full"
            >
              <span
                className="size-3.5 rounded-full ring-1 ring-white/30"
                style={{ backgroundColor: other.colour }}
              />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}
    </li>
  );
}

/** The stock faces whose time the gallery offers, or why the archive's index of them is missing. */
type StockTimes =
  | { readonly ok: true; readonly times: readonly StockTime[] }
  | { readonly ok: false; readonly problem: string };

const NO_STOCK_TIMES: StockTimes = { ok: true, times: [] };

const stockTimeIndexUnreachable = (why: string) =>
  `The archive's index of stock face times could not be fetched (${why}), so only the dot font is offered.`;

/** The stock faces whose time the gallery offers, fetched when the time gallery first opens. */
function useStockTimes(widget: WidgetKind | undefined): StockTimes {
  const [times, setTimes] = useState<StockTimes>(NO_STOCK_TIMES);
  const wanted = widget === 'time';
  useEffect(() => {
    let current = true;
    if (wanted)
      fetchStockTimes().then(
        (fetched) => {
          if (current) setTimes({ ok: true, times: fetched });
        },
        (e: unknown) => {
          if (current) setTimes({ ok: false, problem: stockTimeIndexUnreachable(errorMessage(e)) });
        }
      );
    return () => {
      current = false;
    };
  }, [wanted]);
  return wanted ? times : NO_STOCK_TIMES;
}

const STYLE_ORIGIN_LABELS: Readonly<Record<WidgetKind, string>> = {
  time: "Digits drawn in a dot font, and digits from Samsung's own faces.",
  date: "The day of the month, in the band's built-in fonts.",
  weekday: "The weekday name, in the band's built-in fonts.",
  battery: "A progress line, or the percentage in the band's built-in fonts.",
  steps: "A progress line towards the goal, or the count in the band's built-in fonts.",
  calories: "The count, in the band's built-in fonts.",
  'heart rate': "The beats per minute, in the band's built-in fonts.",
};

const NO_LAYERS: readonly number[] = [];

const TEXT_SWATCHES = TEXT_COLOURS.map(({ name, color }) => ({ name, css: color }));

const nameOfColour = (color: string) => TEXT_COLOURS.find((colour) => colour.color === color)?.name;

const colourNamed = (name: string) => TEXT_COLOURS.find((colour) => colour.name === name)?.color;

const NO_STOCK_FACES: readonly StockTime[] = [];

/**
 * The tiles of the open gallery: the ready styles, then the stock faces' times. One style is added
 * at a time, and none once the gallery has closed, which unmounts them.
 */
function OpenGalleryTiles({
  entries,
  stockTimes,
  widget,
  revision,
  replacing,
  onAdded,
}: {
  readonly entries: readonly GalleryEntry[];
  readonly stockTimes: readonly StockTime[];
  readonly widget: WidgetKind;
  readonly revision: Revision;
  readonly replacing: readonly number[];
  readonly onAdded: () => void;
}) {
  const [adding, setAdding] = useState<AbortController>();
  useEffect(() => () => adding?.abort(), [adding]);
  const addOnce: AddOnce = async (add) => {
    const closing = new AbortController();
    setAdding(closing);
    const refused = await add(closing.signal);
    setAdding(undefined);
    if (refused.length === 0 && !closing.signal.aborted) onAdded();
    return refused;
  };
  const tile = { widget, revision, replacing, disabled: adding !== undefined, addOnce };
  return (
    <>
      {entries.map((entry) => (
        <EntryTile key={entry.name} entry={entry} {...tile} />
      ))}
      {stockTimes.map((face) => (
        <StockTimeTile key={face.id} face={face} {...tile} />
      ))}
    </>
  );
}

/**
 * The styles the gallery has for `widget`, each previewed on the face; picking one adds it as a new
 * group, or draws the layers at `replacing` in it in their place, and closes the gallery. One style
 * is added at a time, and none once the gallery has closed.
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
  const loaded = useViewer((s) => s.loaded);
  const face = loaded?.face;
  const revision = useMemo(() => revisionOf(loaded), [loaded]);
  const [color, setColor] = useState(WHITE);
  const entries = useMemo(
    () => (widget && face ? galleryOf(widget, face, color) : []),
    [widget, face, color]
  );
  const stockTimes = useStockTimes(widget);
  const isColoured = widget !== undefined && widget !== 'time' && entries.length > 0;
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
          {isColoured ? (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-[13px] font-medium text-muted-foreground">Colour</span>
              <ColourSwatches
                swatches={TEXT_SWATCHES}
                value={nameOfColour(color)}
                label="Colour"
                onPick={(name) => setColor(colourNamed(name) ?? color)}
              />
            </div>
          ) : null}
        </SheetHeader>
        {stockTimes.ok ? null : (
          <p className="px-4 text-[13px] text-muted-foreground">{stockTimes.problem}</p>
        )}
        {widget && entries.length === 0 ? (
          <p className="px-4 text-[13px] text-muted-foreground">
            This face has nothing to draw the {widget} with.
          </p>
        ) : null}
        <ul aria-label="Styles" className="grid grid-cols-3 gap-1 overflow-y-auto px-3 pb-4">
          {widget && revision ? (
            <OpenGalleryTiles
              entries={entries}
              stockTimes={stockTimes.ok ? stockTimes.times : NO_STOCK_FACES}
              widget={widget}
              revision={revision}
              replacing={replacing}
              onAdded={onClose}
            />
          ) : null}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
