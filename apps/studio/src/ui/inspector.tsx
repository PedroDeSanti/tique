import { isPlaced } from '@/lib/edit';
import { useState, type KeyboardEvent } from 'react';

import { listShownIn, moveSelected } from './editing';
import { ArrowClockwise, ArrowCounterClockwise } from './icons';
import { IslandButton, PanelHeading } from './island';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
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

function HistoryButtons() {
  const canUndo = useViewer((s) => s.history.past.length > 0);
  const canRedo = useViewer((s) => s.history.future.length > 0);
  return (
    <span className="flex gap-0.5">
      <IslandButton
        aria-label="Undo"
        className="h-7 min-w-7"
        disabled={!canUndo}
        onClick={() => viewer.getState().undo()}
      >
        <ArrowCounterClockwise />
      </IslandButton>
      <IslandButton
        aria-label="Redo"
        className="h-7 min-w-7"
        disabled={!canRedo}
        onClick={() => viewer.getState().redo()}
      >
        <ArrowClockwise />
      </IslandButton>
    </span>
  );
}

/** The selected element of a project: its name and kind, and where it sits, to type a new place. */
export function Inspector() {
  const project = useViewer((s) => s.loaded?.project);
  const selected = useViewer((s) => s.view.selected);
  const list = useViewer(listShownIn);
  if (!project) return null;
  const element = selected === undefined ? undefined : project[list][selected];
  const placed = element && isPlaced(element) ? element : undefined;
  return (
    <section aria-label="Element" className="flex flex-none flex-col border-t">
      <PanelHeading aside={<HistoryButtons />}>
        {element ? `${element.id} · ${element.kind}` : 'Element'}
      </PanelHeading>
      {placed ? (
        <div className="flex gap-3 px-3 pb-3">
          <CoordinateField
            key={`${selected} x ${placed.x}`}
            label="X"
            value={placed.x}
            onCommit={(x) => moveSelected({ dx: x - placed.x, dy: 0 })}
          />
          <CoordinateField
            key={`${selected} y ${placed.y}`}
            label="Y"
            value={placed.y}
            onCommit={(y) => moveSelected({ dx: 0, dy: y - placed.y })}
          />
        </div>
      ) : (
        <p className="px-3 pb-3 text-[12px] text-muted-foreground">
          {element ? 'Kept from the stock face as is.' : 'Select a layer to move it.'}
        </p>
      )}
    </section>
  );
}
