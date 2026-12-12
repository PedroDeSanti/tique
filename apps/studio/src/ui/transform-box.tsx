import { PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import { useRef, type CSSProperties, type PointerEvent } from 'react';

import { boxSize } from '@/lib/layers';
import { draggedBox, handlePoint, HANDLES, selectionBox, type Handle } from '@/lib/resize';
import type { Viewport } from '@/lib/viewport';
import { PANEL_ORIGIN } from '@/lib/device';

import {
  cancelTransform,
  canResizeIn,
  commitTransform,
  isResizing,
  resizesAsText,
  startTransform,
  transformTo,
} from './resizing';
import { captureRealPointer, useFingers } from './pointers';
import { useCoarsePointer, usePhoneLayout } from './use-media-query';
import { useViewer } from './viewer';

type Boxes = readonly (Area | null)[];

/** The side a handle takes the pointer in, in CSS pixels: past a fingertip's 44 on a touch screen. */
const HIT_SIZE = { mouse: 14, touch: 48 } as const;

/**
 * How much of a handle's hit square lies outside the box: most of it on a touch screen, so a
 * finger inside a small selection drags it instead of resizing it.
 */
const OUTSIDE = { mouse: 0.5, touch: 0.75 } as const;

/** Where a handle's hit square of side `hit` starts on one axis of the box. */
function hitStart(point: number, before: boolean, after: boolean, hit: number, outside: number) {
  if (before) return point - hit * outside;
  return after ? point - hit * (1 - outside) : point - hit / 2;
}

const CURSORS: Readonly<Record<Handle, CSSProperties['cursor']>> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

const NAMES: Readonly<Record<Handle, string>> = {
  nw: 'top-left',
  n: 'top',
  ne: 'top-right',
  e: 'right',
  se: 'bottom-right',
  s: 'bottom',
  sw: 'bottom-left',
  w: 'left',
};

interface Gesture {
  readonly handle: Handle;
  readonly base: Area;
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * The selection box's eight handles, which take the pointer (the pixel view draws them): dragging
 * one resizes the selection as one edit on release. On a touch screen they take a fingertip.
 */
export function TransformBox({
  boxes,
  scale,
  place,
}: {
  readonly boxes: Boxes;
  readonly scale: number;
  readonly place: CSSProperties;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>(undefined);
  const selected = useViewer((s) => s.view.selected);
  const transform = useViewer((s) => s.view.transform);
  const resizable = useViewer(canResizeIn);
  const uniform = useViewer(resizesAsText);
  const phone = usePhoneLayout();
  const touch = useCoarsePointer() || phone;
  const fingers = useFingers(() => {
    if (!gesture.current) return;
    gesture.current = undefined;
    cancelTransform();
  });
  const from = selectionBox(boxes, selected);
  const box = transform?.to ?? from;
  if (!resizable || !box || !from) return null;

  const begin = (event: PointerEvent<HTMLElement>, handle: Handle) => {
    if (event.button !== 0 || fingers() > 1 || isResizing()) return;
    event.stopPropagation();
    captureRealPointer(event.currentTarget, event);
    startTransform(boxes);
    gesture.current = { handle, base: box, clientX: event.clientX, clientY: event.clientY };
  };
  const follow = (event: PointerEvent<HTMLElement>) => {
    const at = gesture.current;
    const width = panel.current?.getBoundingClientRect().width;
    if (!at || !width) return;
    const pixels = PANEL_WIDTH / width;
    const offset = {
      dx: Math.round((event.clientX - at.clientX) * pixels),
      dy: Math.round((event.clientY - at.clientY) * pixels),
    };
    const modifiers = { keepAspect: !event.shiftKey, fromCentre: event.altKey, uniform };
    transformTo(draggedBox(at.base, at.handle, offset, modifiers));
  };
  const end = () => {
    if (!gesture.current) return;
    gesture.current = undefined;
    void commitTransform();
  };
  const cancel = () => {
    gesture.current = undefined;
    cancelTransform();
  };
  const hit = (touch ? HIT_SIZE.touch : HIT_SIZE.mouse) / scale;
  const outside = touch ? OUTSIDE.touch : OUTSIDE.mouse;

  return (
    <div ref={panel} className="pointer-events-none absolute" style={place}>
      {HANDLES.map((handle) => {
        const point = handlePoint(box, handle);
        return (
          <button
            type="button"
            key={handle}
            aria-label={`Resize ${NAMES[handle]}`}
            data-no-pan
            className="pointer-events-auto absolute touch-none"
            style={{
              left: hitStart(point.x, handle.includes('w'), handle.includes('e'), hit, outside),
              top: hitStart(point.y, handle.includes('n'), handle.includes('s'), hit, outside),
              width: hit,
              height: hit,
              cursor: CURSORS[handle],
            }}
            onPointerDown={(event) => begin(event, handle)}
            onPointerMove={follow}
            onPointerUp={end}
            onPointerCancel={cancel}
          />
        );
      })}
    </div>
  );
}

const percent = (after: number, before: number) => `${Math.round((after / before) * 100)}%`;

/**
 * The selection's size in pixels and against its size before the drag, and its place, under its
 * box on the screen: while a handle is dragged, or always once Ctrl or Cmd with T shows it.
 */
export function SizeReadout({ boxes, view }: { readonly boxes: Boxes; readonly view: Viewport }) {
  const selected = useViewer((s) => s.view.selected);
  const transform = useViewer((s) => s.view.transform);
  const sizeShown = useViewer((s) => s.view.sizeShown);
  const resizable = useViewer(canResizeIn);
  const from = transform?.from ?? selectionBox(boxes, selected);
  const to = transform?.to ?? from;
  if (!resizable || !from || !to || !(transform || sizeShown)) return null;
  const before = boxSize(from);
  const after = boxSize(to);
  return (
    <div
      aria-label="Transform"
      className="pointer-events-none absolute rounded-md bg-popover/90 px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-popover-foreground tabular-nums shadow"
      style={{
        left: view.x + (PANEL_ORIGIN.x + to.x1) * view.scale,
        top: view.y + (PANEL_ORIGIN.y + to.y2 + 1) * view.scale + 14,
      }}
    >
      W {after.width} px {percent(after.width, before.width)} · H {after.height} px{' '}
      {percent(after.height, before.height)} · X {to.x1} · Y {to.y1}
    </div>
  );
}
