import { DataSource, dataSourceName } from '@fit3/format';
import { isTurnable, picturesOf, sourceId, type Element } from '@fit3/project';
import type { Area } from '@fit3/render';
import { useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';

import { hasSource, isPlaced, type SourcedElement } from '@/lib/edit';
import { DOT_COLOURS, dotLookOf, type DotColour, type DotSize } from '@/lib/dot-digits';
import { groupOf, soleIndex } from '@/lib/groups';
import { blockOf, placeAfter, whyFixed, type LayerMove } from '@/lib/order';
import { TEXT_COLOURS, textColourOf } from '@/lib/text-styles';
import { isTimeDigits } from '@/lib/widget-style';

import { BackgroundFill } from './background-fill';
import { ColourSwatches } from './colour-swatches';
import {
  canAddOrRemoveIn,
  listShownIn,
  moveSelected,
  moveSelectedLayers,
  recolourSelected,
  removeSelected,
  replaceSelectedPictures,
  setSelectedColour,
  setSelectedRotation,
  setSelectedSource,
} from './editing';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowDown,
  ArrowLineDown,
  ArrowLineUp,
  ArrowUp,
  Clock,
  ImageSquare,
  Trash,
} from './icons';
import { Hint, IslandButton, PanelHeading } from './island';
import { takePickedFiles } from './open-files';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { cn } from './primitives/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './primitives/select';
import { ResizeFields } from './resize-fields';
import { StyleGallery } from './style-gallery';
import { useViewer, viewer } from './viewer';

/** Whether `n` fits a coordinate of `face.json`: a signed 16-bit integer. */
const isCoordinate = (n: number) => Number.isInteger(n) && n >= -32_768 && n <= 32_767;

/** A number typed in: committed on Enter or on leaving the field when `accepts` it, reset on Escape. */
function NumberField({
  label,
  value,
  accepts,
  onCommit,
}: {
  readonly label: 'X' | 'Y' | 'Rotation';
  readonly value: number;
  readonly accepts: (value: number) => boolean;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const typed = Number(draft);
    if (draft.trim() !== '' && accepts(typed)) onCommit(typed);
    else setDraft(String(value));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') setDraft(String(value));
  };
  const id = `element-${label.toLowerCase()}`;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        inputMode="numeric"
        className="h-8 font-mono tabular-nums max-md:h-10"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

/** A button that asks for PNG files and hands over the ones picked. */
function PngPicker({
  multiple = false,
  onFiles,
  ...props
}: Omit<ComponentProps<typeof IslandButton>, 'onClick'> & {
  readonly multiple?: boolean;
  readonly onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IslandButton {...props} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        accept="image/png"
        multiple={multiple}
        hidden
        onChange={(event) => {
          const files = takePickedFiles(event.target);
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

const SMALL_BUTTON = 'h-7 min-w-7';

function HeadingButtons() {
  const canUndo = useViewer((s) => s.history.past.length > 0);
  const canRedo = useViewer((s) => s.history.future.length > 0);
  return (
    <span className="flex gap-0.5">
      <IslandButton
        aria-label="Undo"
        className={SMALL_BUTTON}
        disabled={!canUndo}
        onClick={() => viewer.getState().undo()}
      >
        <ArrowCounterClockwise />
      </IslandButton>
      <IslandButton
        aria-label="Redo"
        className={SMALL_BUTTON}
        disabled={!canRedo}
        onClick={() => viewer.getState().redo()}
      >
        <ArrowClockwise />
      </IslandButton>
    </span>
  );
}

const NAMED_SOURCES = Object.values(DataSource).filter((id) => typeof id === 'number');

/** The data source an element draws, picked from the firmware's sources by name. */
function SourceField({ element }: { readonly element: SourcedElement }) {
  const current = sourceId(element.source);
  const choices =
    current === undefined || NAMED_SOURCES.includes(current)
      ? NAMED_SOURCES
      : [current, ...NAMED_SOURCES];
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="element-source" className="w-12 text-muted-foreground">
        Source
      </Label>
      <Select
        value={current === undefined ? undefined : String(current)}
        onValueChange={(value) => setSelectedSource(Number(value))}
      >
        <SelectTrigger id="element-source" className="h-8 flex-1 max-md:h-10">
          <SelectValue placeholder={String(element.source)} />
        </SelectTrigger>
        <SelectContent>
          {choices.map((id) => (
            <SelectItem key={id} value={String(id)}>
              {dataSourceName(id)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** How many pictures an element has, and a button to replace them with picked PNGs. */
function PicturesField({ pictures }: { readonly pictures: readonly string[] }) {
  const frames = pictures.length === 1 ? pictures[0] : `${pictures.length} pictures`;
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 text-[13px] font-medium text-muted-foreground">Pictures</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{frames}</span>
      <PngPicker
        multiple={pictures.length > 1}
        variant="outline"
        className="h-8 max-md:h-10"
        onFiles={(files) => void replaceSelectedPictures(files)}
      >
        <ImageSquare />
        Replace
      </PngPicker>
    </div>
  );
}

/** The swatches that draw the selected text or rule in another colour. */
function ColourField({ color }: { readonly color: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 text-[13px] font-medium text-muted-foreground">Colour</span>
      <ColourSwatches
        swatches={TEXT_COLOURS}
        value={textColourOf(color)}
        label="Colour"
        onPick={(picked) => setSelectedColour(picked.color)}
      />
    </div>
  );
}

function ElementFields({ element }: { readonly element: Element }) {
  const canRemove = useViewer(canAddOrRemoveIn);
  const pictures = picturesOf(element);
  if (!isPlaced(element))
    return (
      <p className="px-3 pb-3 text-[12px] text-muted-foreground">Kept from the stock face as is.</p>
    );
  return (
    <div className="grid grid-cols-1 gap-2 px-3 pb-3">
      <div className="flex gap-3">
        <NumberField
          key={`${element.id} x ${element.x}`}
          label="X"
          value={element.x}
          accepts={isCoordinate}
          onCommit={(x) => moveSelected({ dx: x - element.x, dy: 0 })}
        />
        <NumberField
          key={`${element.id} y ${element.y}`}
          label="Y"
          value={element.y}
          accepts={isCoordinate}
          onCommit={(y) => moveSelected({ dx: 0, dy: y - element.y })}
        />
      </div>
      {hasSource(element) ? <SourceField element={element} /> : null}
      {element.kind === 'text' || element.kind === 'rule' ? (
        <ColourField color={element.color} />
      ) : null}
      {isTurnable(element) ? (
        <NumberField
          key={`${element.id} rotation ${element.rotation ?? 0}`}
          label="Rotation"
          value={element.rotation ?? 0}
          accepts={Number.isFinite}
          onCommit={setSelectedRotation}
        />
      ) : null}
      {pictures.length > 0 ? <PicturesField pictures={pictures} /> : null}
      <BackgroundFill />
      {canRemove ? (
        <IslandButton
          variant="outline"
          className="h-8 text-destructive max-md:h-10"
          onClick={removeSelected}
        >
          <Trash />
          Remove
        </IslandButton>
      ) : null}
    </div>
  );
}

/** The swatches that draw the selected dot-font time in another colour, in its place. */
function DotColourField({ size, colour }: { readonly size: DotSize; readonly colour: DotColour }) {
  const recolour = async (to: DotColour) => {
    const problems = await recolourSelected(size, to);
    const { fail, request } = viewer.getState();
    if (problems.length > 0) fail(request, problems);
  };
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 text-[13px] font-medium text-muted-foreground">Colour</span>
      <ColourSwatches
        swatches={DOT_COLOURS}
        value={colour}
        label="Colour"
        onPick={(picked) => void recolour(picked)}
      />
    </div>
  );
}

/** For the time: a button that redraws its digits in another gallery style, and their dot colour. */
function TimeStyleFields({ digits }: { readonly digits: readonly Element[] }) {
  const selected = useViewer((s) => s.view.selected);
  const [restyling, setRestyling] = useState(false);
  const [first] = digits.flatMap(picturesOf);
  const look = first === undefined ? undefined : dotLookOf(first);
  return (
    <div className="grid gap-2 px-3 pb-3">
      <IslandButton
        variant="outline"
        className="h-8 max-md:h-10"
        onClick={() => setRestyling(true)}
      >
        <Clock />
        Change style…
      </IslandButton>
      {look ? <DotColourField size={look.size} colour={look.colour} /> : null}
      <StyleGallery
        widget={restyling ? 'time' : undefined}
        replacing={selected}
        onClose={() => setRestyling(false)}
      />
    </div>
  );
}

/** What the inspector says of several selected layers: their group's name, and how many they are. */
function SelectionSummary({ indices }: { readonly indices: readonly number[] }) {
  const list = useViewer(listShownIn);
  const canRestyle = useViewer(canAddOrRemoveIn);
  const elements = useViewer((s) => s.loaded?.project?.[list]) ?? [];
  const group = groupOf(elements, indices);
  const members = indices.flatMap((index) => elements[index] ?? []);
  return (
    <>
      <p className="px-3 pb-3 text-[12px] text-muted-foreground">
        {group ?? 'Selection'} · {indices.length} layers, moved together.
      </p>
      {canRestyle && group !== undefined && isTimeDigits(members) ? (
        <TimeStyleFields digits={members} />
      ) : null}
    </>
  );
}

const LAYER_MOVES: readonly {
  readonly move: LayerMove;
  readonly label: string;
  readonly shortcut: string;
  readonly icon: ReactNode;
}[] = [
  { move: 'back', label: 'Send to back', shortcut: 'Ctrl Shift [', icon: <ArrowLineDown /> },
  { move: 'backward', label: 'Send backward', shortcut: 'Ctrl [', icon: <ArrowDown /> },
  { move: 'forward', label: 'Bring forward', shortcut: 'Ctrl ]', icon: <ArrowUp /> },
  { move: 'front', label: 'Bring to front', shortcut: 'Ctrl Shift ]', icon: <ArrowLineUp /> },
];

/** The buttons that move the selection, with its groups, up and down the draw order, or why it cannot move. */
function LayerOrderField() {
  const list = useViewer(listShownIn);
  const elements = useViewer((s) => s.loaded?.project?.[list]) ?? [];
  const selected = useViewer((s) => s.view.selected);
  if (selected.length === 0) return null;
  const block = blockOf(elements, selected);
  const reason = whyFixed(list, elements, selected);
  return (
    <div className="grid gap-1.5 px-3 pb-3">
      <div className="flex items-center gap-2">
        <span className="w-12 text-[13px] font-medium text-muted-foreground">Order</span>
        <div className="flex gap-1">
          {LAYER_MOVES.map(({ move, label, shortcut, icon }) => (
            <Hint key={move} label={label} shortcut={shortcut}>
              <IslandButton
                variant="outline"
                aria-label={label}
                className="h-8 min-w-8 px-0 max-md:h-11 max-md:min-w-11"
                disabled={!block || placeAfter(elements, block, move) === undefined}
                onClick={() => moveSelectedLayers(move)}
              >
                {icon}
              </IslandButton>
            </Hint>
          ))}
        </div>
      </div>
      {reason ? <p className="text-[12px] text-muted-foreground">{reason}</p> : null}
    </div>
  );
}

function SelectionBody({
  element,
  selected,
}: {
  readonly element: Element | undefined;
  readonly selected: readonly number[];
}) {
  if (element) return <ElementFields element={element} />;
  if (selected.length > 1) return <SelectionSummary indices={selected} />;
  return <p className="px-3 pb-3 text-[12px] text-muted-foreground">Select a layer to edit it.</p>;
}

/**
 * The selected element of a project: where it sits, what it draws from and its pictures, to change
 * them, and its size or its group's, drawn in `boxes`; and the buttons that add a picture, undo and
 * redo. Several selected layers are summed up.
 */
export function Inspector({
  boxes,
  className = 'max-h-[60%] flex-none',
}: {
  readonly boxes: readonly (Area | null)[];
  readonly className?: string;
}) {
  const project = useViewer((s) => s.loaded?.project);
  const selected = useViewer((s) => s.view.selected);
  const list = useViewer(listShownIn);
  if (!project) return null;
  const index = soleIndex(selected);
  const element = index === undefined ? undefined : project[list][index];
  return (
    <section
      aria-label="Element"
      className={cn('flex min-h-0 flex-col overflow-y-auto border-t', className)}
    >
      <PanelHeading aside={<HeadingButtons />}>
        {element ? `${element.id} · ${element.kind}` : 'Element'}
      </PanelHeading>
      <SelectionBody element={element} selected={selected} />
      <LayerOrderField />
      <ResizeFields boxes={boxes} />
    </section>
  );
}
