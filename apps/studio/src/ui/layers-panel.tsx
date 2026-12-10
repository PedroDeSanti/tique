import { aod as aodStyle, type Face } from '@fit3/format';
import type { Area } from '@fit3/render';
import { useId, type MouseEvent } from 'react';

import { boxSize, layersOf, type Layer } from '@/lib/layers';
import { layerThumbnail } from '@/lib/thumbnails';
import { isLayerShown } from '@/lib/viewer-store';

import { useShownStyle } from './hooks';
import { Eye, EyeSlash, Stack } from './icons';
import { Hint, PanelHeading } from './island';
import { LayerThumbnail } from './layer-thumbnail';
import { Toggle } from './primitives/toggle';
import { cn } from './primitives/utils';
import { useLongPress } from './use-long-press';
import { viewer, useViewer } from './viewer';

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
 * The eye that hides or shows a layer; an Alt-click or a long press shows that layer alone, and
 * another shows every layer again.
 */
function LayerEye({
  index,
  name,
  soloHintId,
}: {
  readonly index: number;
  readonly name: string;
  readonly soloHintId: string;
}) {
  const hidden = useViewer((s) => s.view.hiddenLayers.has(index));
  const soloed = useViewer((s) => s.view.soloLayer === index);
  const toggleSolo = () => viewer.getState().toggleSolo(index);
  const longPress = useLongPress(toggleSolo);
  const soloOnAltClick = (event: MouseEvent) => {
    const soloing = event.altKey;
    if (soloing) toggleSolo();
    if (soloing || longPress.consumeClick()) event.preventDefault();
  };
  return (
    <Hint
      label={hidden ? 'Show' : 'Hide'}
      shortcut={soloed ? 'Alt-click to show all' : 'Alt-click to solo'}
      side="right"
    >
      <Toggle
        className={LAYER_TOGGLE}
        aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`}
        aria-describedby={soloHintId}
        pressed={hidden}
        {...longPress.handlers}
        onClick={soloOnAltClick}
        onPressedChange={() => viewer.getState().toggleHidden(index)}
      >
        {hidden ? <EyeSlash /> : <Eye />}
      </Toggle>
    </Hint>
  );
}

function LayerRow({
  face,
  layer,
  soloHintId,
}: {
  readonly face: Face;
  readonly layer: Layer;
  readonly soloHintId: string;
}) {
  const hovered = useViewer((s) => s.view.hoverLayer === layer.index);
  const selected = useViewer((s) => s.view.selected === layer.index);
  const shown = useViewer((s) => isLayerShown(s.view, layer.index));
  const fonts = useViewer((s) => s.fonts?.pack);
  const showsAod = useViewer((s) => s.preview.aod) && aodStyle(face) !== undefined;
  const name = layer.id ?? layer.type;
  return (
    <li
      onPointerEnter={() => viewer.getState().setView({ hoverLayer: layer.index })}
      onPointerLeave={() => viewer.getState().setView({ hoverLayer: undefined })}
      className={cn(
        'flex items-center gap-2.5 rounded-[10px] py-1.5 pr-1 pl-2 text-[13px]',
        hovered && 'bg-accent',
        selected && 'bg-primary/15'
      )}
      data-shown={shown}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => viewer.getState().select(selected ? undefined : layer.index)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring',
          !shown && 'opacity-40'
        )}
      >
        <LayerThumbnail thumbnail={layerThumbnail(face, showsAod, fonts, layer.index)} />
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
      <LayerEye index={layer.index} name={name} soloHintId={soloHintId} />
    </li>
  );
}

/**
 * The shown style's layers, top first, each with a thumbnail of it alone and the eye that hides
 * it, or with an Alt-click or a long press shows it alone, in the preview.
 */
export function LayersPanel({ boxes }: { readonly boxes: readonly (Area | null)[] }) {
  const face = useViewer((s) => s.loaded?.face);
  const project = useViewer((s) => s.loaded?.project);
  const aod = useViewer((s) => s.preview.aod);
  const style = useShownStyle();
  const soloHintId = useId();
  if (!style || !face) return null;
  const elements = aod ? project?.aod : project?.style;
  const layers = layersOf(
    style,
    boxes,
    elements?.map((e) => e.id)
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeading aside={<span className="font-mono tabular-nums">{layers.length}</span>}>
        <Stack /> {aod ? 'AOD layers' : 'Layers'}
      </PanelHeading>
      <p id={soloHintId} hidden>
        Alt-click or long-press to show only this layer, and again to show every layer.
      </p>
      <ol className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5" aria-label="Layers">
        {layers.toReversed().map((layer) => (
          <LayerRow key={layer.index} face={face} layer={layer} soloHintId={soloHintId} />
        ))}
      </ol>
    </div>
  );
}
