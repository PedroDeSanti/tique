import { DataSource, dataSourceName } from '@fit3/format';
import { picturesOf, sourceId, type Element } from '@fit3/project';
import { useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';

import { hasSource, isPlaced, type SourcedElement } from '@/lib/edit';
import { groupOf, soleIndex } from '@/lib/groups';

import { BackgroundFill } from './background-fill';
import {
  addPicture,
  canAddOrRemoveIn,
  listShownIn,
  moveSelected,
  removeSelected,
  replaceSelectedPictures,
  setSelectedSource,
} from './editing';
import { ArrowClockwise, ArrowCounterClockwise, ImageSquare, Plus, Trash } from './icons';
import { IslandButton, PanelHeading } from './island';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './primitives/select';
import { useViewer, viewer } from './viewer';

/** Whether `n` fits a coordinate of `face.json`: a signed 16-bit integer. */
const isCoordinate = (n: number) => Number.isInteger(n) && n >= -32_768 && n <= 32_767;

/** A coordinate typed in: committed on Enter or on leaving the field, reset on Escape. */
function CoordinateField({
  label,
  value,
  onCommit,
}: {
  readonly label: 'X' | 'Y';
  readonly value: number;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const typed = Number(draft);
    if (draft.trim() !== '' && isCoordinate(typed)) onCommit(typed);
    else setDraft(String(value));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') setDraft(String(value));
  };
  const id = `element-${label.toLowerCase()}`;
  return (
    <div className="flex flex-1 items-center gap-2">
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

/** The files picked in `input`, emptying it so that picking the same file again is a change. */
function takePickedFiles(input: HTMLInputElement): File[] {
  const files = [...(input.files ?? [])];
  input.value = '';
  return files;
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
  const canAdd = useViewer(canAddOrRemoveIn);
  return (
    <span className="flex gap-0.5">
      <PngPicker
        aria-label="Add picture"
        className={SMALL_BUTTON}
        disabled={!canAdd}
        onFiles={([file]) => {
          if (file) void addPicture(file);
        }}
      >
        <Plus />
      </PngPicker>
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

function ElementFields({ element }: { readonly element: Element }) {
  const canRemove = useViewer(canAddOrRemoveIn);
  const pictures = picturesOf(element);
  if (!isPlaced(element))
    return (
      <p className="px-3 pb-3 text-[12px] text-muted-foreground">Kept from the stock face as is.</p>
    );
  return (
    <div className="grid gap-2 px-3 pb-3">
      <div className="flex gap-3">
        <CoordinateField
          key={`${element.id} x ${element.x}`}
          label="X"
          value={element.x}
          onCommit={(x) => moveSelected({ dx: x - element.x, dy: 0 })}
        />
        <CoordinateField
          key={`${element.id} y ${element.y}`}
          label="Y"
          value={element.y}
          onCommit={(y) => moveSelected({ dx: 0, dy: y - element.y })}
        />
      </div>
      {hasSource(element) ? <SourceField element={element} /> : null}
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

/** What the inspector says of several selected layers: their group's name, and how many they are. */
function SelectionSummary({ indices }: { readonly indices: readonly number[] }) {
  const list = useViewer(listShownIn);
  const elements = useViewer((s) => s.loaded?.project?.[list]) ?? [];
  const group = groupOf(elements, indices);
  return (
    <p className="px-3 pb-3 text-[12px] text-muted-foreground">
      {group ?? 'Selection'} · {indices.length} layers, moved together.
    </p>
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
 * them; and the buttons that add a picture, undo and redo. Several selected layers are summed up.
 */
export function Inspector() {
  const project = useViewer((s) => s.loaded?.project);
  const selected = useViewer((s) => s.view.selected);
  const list = useViewer(listShownIn);
  if (!project) return null;
  const index = soleIndex(selected);
  const element = index === undefined ? undefined : project[list][index];
  return (
    <section aria-label="Element" className="flex flex-none flex-col border-t">
      <PanelHeading aside={<HeadingButtons />}>
        {element ? `${element.id} · ${element.kind}` : 'Element'}
      </PanelHeading>
      <SelectionBody element={element} selected={selected} />
    </section>
  );
}
