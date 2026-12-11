import { aod as aodStyle, type Face } from '@fit3/format';
import { runsOf, type Element } from '@fit3/project';
import type { Area } from '@fit3/render';
import { useId, useState, type DragEvent, type HTMLAttributes, type MouseEvent } from 'react';

import { extendedTo, sameLayers, soleIndex } from '@/lib/groups';
import { boxSize, layersOf, type Layer } from '@/lib/layers';
import { blockOf, placesFor } from '@/lib/order';
import { layerThumbnail } from '@/lib/thumbnails';
import { isLayerShown } from '@/lib/viewer-store';

import { AddMenu } from './add-menu';
import { canAddOrRemoveIn, listShown, moveLayersTo } from './editing';
import { useShownStyle } from './hooks';
import { CaretDown, CaretRight, Eye, EyeSlash, Stack } from './icons';
import { Hint, PanelHeading } from './island';
import { LayerThumbnail } from './layer-thumbnail';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './primitives/collapsible';
import { Toggle } from './primitives/toggle';
import { cn } from './primitives/utils';
import { useLongPress } from './use-long-press';
import { useCoarsePointer } from './use-media-query';
import { viewer, useViewer } from './viewer';

/** A row's handlers and marks for dragging it, and for dropping a dragged row above or below it. */
type RowDrag = (indices: readonly number[]) => HTMLAttributes<HTMLElement>;

const DROP_MARK =
  'data-[drop=above]:shadow-[inset_0_2px_0_0_var(--color-primary)] data-[drop=below]:shadow-[inset_0_-2px_0_0_var(--color-primary)]';

type Edge = 'above' | 'below';

const edgeUnder = (event: DragEvent<HTMLElement>): Edge => {
  const row = event.currentTarget.getBoundingClientRect();
  return event.clientY < row.top + row.height / 2 ? 'above' : 'below';
};

/**
 * Dragging layer rows up and down the list with a mouse, top first as the list shows them: a row
 * carries its layer with the rest of its group, and marks where it would land, above or below the
 * row under the pointer, only where the compiler allows that order. Dropping it there is one edit.
 * A phone moves layers with the inspector's buttons instead, so its rows do not drag.
 */
function useRowDrag(elements: readonly Element[]): RowDrag | undefined {
  const coarse = useCoarsePointer();
  const [block, setBlock] = useState<readonly number[]>();
  const [mark, setMark] = useState<{ row: string; edge: Edge; place: number }>();
  if (coarse) return undefined;
  const end = () => {
    setBlock(undefined);
    setMark(undefined);
  };
  const placeBeside = (indices: readonly number[], edge: Edge) => {
    if (!block) return undefined;
    const landsBelow =
      edge === 'above'
        ? (index: number) => index <= Math.max(...indices)
        : (index: number) => index < Math.min(...indices);
    const place = [...elements.keys()].filter(
      (index) => !block.includes(index) && landsBelow(index)
    ).length;
    return placesFor(elements, block).includes(place) ? place : undefined;
  };
  return (indices) => {
    const row = indices.join();
    return {
      draggable: true,
      'data-drop': mark?.row === row ? mark.edge : undefined,
      onDragStart: (event) => {
        const dragged = blockOf(elements, indices);
        if (!dragged || placesFor(elements, dragged).length < 2) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'move';
        setBlock(dragged);
      },
      onDragOver: (event) => {
        const edge = edgeUnder(event);
        const place = placeBeside(indices, edge);
        if (place === undefined) {
          setMark(undefined);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (mark?.row !== row || mark.edge !== edge) setMark({ row, edge, place });
      },
      onDrop: (event) => {
        event.preventDefault();
        if (block && mark) moveLayersTo(block, mark.place);
        end();
      },
      onDragEnd: end,
    };
  };
}

const LAYER_TOGGLE =
  'size-8 min-w-8 flex-none rounded-[8px] px-0 text-muted-foreground data-[state=on]:bg-accent data-[state=on]:text-foreground max-md:size-11';

function layerDetails(layer: Layer): string {
  const size = layer.box && boxSize(layer.box);
  return [
    layer.id ? layer.type : undefined,
    layer.source,
    layer.frames > 1 ? `${layer.frames} frames` : undefined,
    size ? `${size.width}×${size.height}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The eye that hides or shows a layer, or every member of a group; on a single layer an Alt-click or
 * a long press shows that layer alone, and another shows every layer again.
 */
function LayerEye({
  indices,
  name,
  soloHintId,
}: {
  readonly indices: readonly number[];
  readonly name: string;
  readonly soloHintId: string;
}) {
  const sole = soleIndex(indices);
  const hidden = useViewer((s) => indices.every((index) => s.view.hiddenLayers.has(index)));
  const soloed = useViewer((s) => sole !== undefined && s.view.soloLayer === sole);
  const toggleSolo = () => {
    if (sole !== undefined) viewer.getState().toggleSolo(sole);
  };
  const longPress = useLongPress(toggleSolo);
  const soloOnAltClick = (event: MouseEvent) => {
    const soloing = event.altKey && sole !== undefined;
    if (soloing) toggleSolo();
    if (soloing || longPress.consumeClick()) event.preventDefault();
  };
  const soloHint = soloed ? 'Alt-click to show all' : 'Alt-click to solo';
  return (
    <Hint
      label={hidden ? 'Show' : 'Hide'}
      shortcut={sole === undefined ? undefined : soloHint}
      side="right"
    >
      <Toggle
        className={LAYER_TOGGLE}
        aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`}
        aria-describedby={sole === undefined ? undefined : soloHintId}
        pressed={hidden}
        {...longPress.handlers}
        onClick={soloOnAltClick}
        onPressedChange={(hide) => viewer.getState().setHidden(indices, hide)}
      >
        {hidden ? <EyeSlash /> : <Eye />}
      </Toggle>
    </Hint>
  );
}

/**
 * Selects the layers `indices` on a click, or drops them when they alone are selected; a Shift-click
 * stretches the selection over to them.
 */
function selectOnClick(indices: readonly number[], event: MouseEvent) {
  const { loaded, view, select } = viewer.getState();
  if (event.shiftKey) {
    select(extendedTo(loaded?.project?.[listShown()] ?? [], view.selected, indices));
    return;
  }
  select(sameLayers(view.selected, indices) ? [] : indices);
}

function LayerRow({
  face,
  layer,
  soloHintId,
  drag,
  nested = false,
}: {
  readonly face: Face;
  readonly layer: Layer;
  readonly soloHintId: string;
  readonly drag: RowDrag | undefined;
  readonly nested?: boolean;
}) {
  const hovered = useViewer((s) => s.view.hoverLayer === layer.index);
  const selected = useViewer((s) => s.view.selected.includes(layer.index));
  const shown = useViewer((s) => isLayerShown(s.view, layer.index));
  const fonts = useViewer((s) => s.fonts);
  const showsAod = useViewer((s) => s.preview.aod) && aodStyle(face) !== undefined;
  const name = layer.id ?? layer.type;
  return (
    <li
      {...drag?.([layer.index])}
      onPointerEnter={() => viewer.getState().setView({ hoverLayer: layer.index })}
      onPointerLeave={() => viewer.getState().setView({ hoverLayer: undefined })}
      className={cn(
        'flex items-center gap-2.5 rounded-[10px] py-1.5 pr-1 pl-2 text-[13px]',
        DROP_MARK,
        nested && 'pl-8',
        hovered && 'bg-accent',
        selected && 'bg-primary/15'
      )}
      data-shown={shown}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={(event) => selectOnClick([layer.index], event)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring',
          !shown && 'opacity-40'
        )}
      >
        <LayerThumbnail thumbnail={layerThumbnail(face, showsAod, fonts, [layer.index])} />
        <span className="grid min-w-0 flex-1 leading-snug">
          <span className="flex items-baseline gap-2">
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {layer.index}
            </span>
            <span className="truncate font-medium">{name}</span>
          </span>
          <span className="truncate text-[12px] text-muted-foreground">{layerDetails(layer)}</span>
        </span>
      </button>
      <LayerEye indices={[layer.index]} name={name} soloHintId={soloHintId} />
    </li>
  );
}

/**
 * A layer group: one row with its name and member count, which selects every member, and its
 * members under it, folded until the chevron opens them.
 */
function LayerGroup({
  face,
  name,
  layers,
  soloHintId,
  drag,
}: {
  readonly face: Face;
  readonly name: string;
  readonly layers: readonly Layer[];
  readonly soloHintId: string;
  readonly drag: RowDrag | undefined;
}) {
  const [open, setOpen] = useState(false);
  const indices = layers.map((layer) => layer.index);
  const selected = useViewer((s) => indices.every((index) => s.view.selected.includes(index)));
  const fonts = useViewer((s) => s.fonts);
  const showsAod = useViewer((s) => s.preview.aod) && aodStyle(face) !== undefined;
  return (
    <li>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div
          {...drag?.(indices)}
          className={cn(
            'flex items-center gap-1 rounded-[10px] py-1.5 pr-1 pl-0.5 text-[13px]',
            DROP_MARK,
            selected && 'bg-primary/15'
          )}
        >
          <CollapsibleTrigger
            aria-label={`${open ? 'Fold' : 'Open'} ${name}`}
            className="grid size-7 flex-none place-items-center rounded-[8px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11"
          >
            {open ? <CaretDown /> : <CaretRight />}
          </CollapsibleTrigger>
          <button
            type="button"
            aria-pressed={selected}
            onClick={(event) => selectOnClick(indices, event)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LayerThumbnail thumbnail={layerThumbnail(face, showsAod, fonts, indices)} />
            <span className="grid min-w-0 flex-1 leading-snug">
              <span className="truncate font-medium">{name}</span>
              <span className="text-[12px] text-muted-foreground">
                {layers.length} {layers.length === 1 ? 'layer' : 'layers'}
              </span>
            </span>
          </button>
          <LayerEye indices={indices} name={name} soloHintId={soloHintId} />
        </div>
        <CollapsibleContent>
          <ol aria-label={name}>
            {layers.toReversed().map((layer) => (
              <LayerRow
                key={layer.index}
                face={face}
                layer={layer}
                soloHintId={soloHintId}
                drag={drag}
                nested
              />
            ))}
          </ol>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/**
 * The shown style's layers, top first, each with a thumbnail of it alone and the eye that hides
 * it, or with an Alt-click or a long press shows it alone, in the preview. A layer group folds its
 * members under one row.
 */
export function LayersPanel({ boxes }: { readonly boxes: readonly (Area | null)[] }) {
  const face = useViewer((s) => s.loaded?.face);
  const project = useViewer((s) => s.loaded?.project);
  const aod = useViewer((s) => s.preview.aod);
  const style = useShownStyle();
  const soloHintId = useId();
  const canAdd = useViewer(canAddOrRemoveIn);
  const list = aod ? 'aod' : 'style';
  const elements = project?.[list];
  const drag = useRowDrag(elements ?? []);
  if (!style || !face) return null;
  const layers = layersOf(
    style,
    boxes,
    elements?.map((e) => e.id)
  );
  const runs = runsOf(layers, (layer) => elements?.[layer.index]?.group);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeading
        aside={
          <span className="flex items-center gap-2">
            {canAdd ? <AddMenu labelled className="h-7" /> : null}
            <span className="font-mono tabular-nums">{layers.length}</span>
          </span>
        }
      >
        <Stack /> {aod ? 'AOD layers' : 'Layers'}
      </PanelHeading>
      <p id={soloHintId} hidden>
        Alt-click or long-press to show only this layer, and again to show every layer.
      </p>
      <ol className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5" aria-label="Layers">
        {runs
          .toReversed()
          .flatMap(({ group, items }) =>
            group === undefined
              ? items.map((layer) => (
                  <LayerRow
                    key={layer.index}
                    face={face}
                    layer={layer}
                    soloHintId={soloHintId}
                    drag={elements && drag}
                  />
                ))
              : [
                  <LayerGroup
                    key={`${list}:${group}`}
                    face={face}
                    name={group}
                    layers={items}
                    soloHintId={soloHintId}
                    drag={elements && drag}
                  />,
                ]
          )}
      </ol>
    </div>
  );
}
