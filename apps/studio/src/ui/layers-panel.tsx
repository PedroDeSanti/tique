import { aod as aodStyle, type Face } from '@fit3/format';
import type { Area } from '@fit3/render';
import type { MouseEvent } from 'react';

import { boxSize, layersOf, type Layer } from '@/lib/layers';
import { layerThumbnail } from '@/lib/thumbnails';
import { isLayerShown } from '@/lib/viewer-store';

import { useShownStyle } from './hooks';
import { Crosshair, Eye, EyeSlash, Stack } from './icons';
import { PanelHeading } from './island';
import { LayerThumbnail } from './layer-thumbnail';
import { Toggle } from './primitives/toggle';
import { cn } from './primitives/utils';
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

/** Solo the layer on an Alt-click, instead of the click's own toggle. */
function soloOnAltClick(index: number) {
  return (event: MouseEvent) => {
    if (!event.altKey) return;
    event.preventDefault();
    viewer.getState().toggleSolo(index);
  };
}

function LayerRow({ face, layer }: { readonly face: Face; readonly layer: Layer }) {
  const hovered = useViewer((s) => s.view.hoverLayer === layer.index);
  const hidden = useViewer((s) => s.view.hiddenLayers.has(layer.index));
  const soloed = useViewer((s) => s.view.soloLayer === layer.index);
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
        hovered && 'bg-accent'
      )}
      data-shown={shown}
    >
      <span className={cn('flex min-w-0 flex-1 items-center gap-2.5', !shown && 'opacity-40')}>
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
      </span>
      <Toggle
        className={LAYER_TOGGLE}
        aria-label={`Solo ${name}`}
        title="Show only this layer"
        pressed={soloed}
        onPressedChange={() => viewer.getState().toggleSolo(layer.index)}
      >
        <Crosshair />
      </Toggle>
      <Toggle
        className={LAYER_TOGGLE}
        aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`}
        title="Hide or show (Alt-click to solo)"
        pressed={hidden}
        onClick={soloOnAltClick(layer.index)}
        onPressedChange={() => viewer.getState().toggleHidden(layer.index)}
      >
        {hidden ? <EyeSlash /> : <Eye />}
      </Toggle>
    </li>
  );
}

/**
 * The shown style's layers, top first, each with a thumbnail of it alone and the buttons that
 * hide it or show it alone in the preview.
 */
export function LayersPanel({ boxes }: { readonly boxes: readonly (Area | null)[] }) {
  const face = useViewer((s) => s.loaded?.face);
  const project = useViewer((s) => s.loaded?.project);
  const aod = useViewer((s) => s.preview.aod);
  const style = useShownStyle();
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
      <ol className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5" aria-label="Layers">
        {layers.toReversed().map((layer) => (
          <LayerRow key={layer.index} face={face} layer={layer} />
        ))}
      </ol>
    </div>
  );
}
