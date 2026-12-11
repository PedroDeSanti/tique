import { PANEL_WIDTH } from '@fit3/format';
import type { Area } from '@fit3/render';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

import { boxSize } from '@/lib/layers';
import { draggedBox, HANDLES, selectionBox, type Handle } from '@/lib/resize';

import {
  cancelTransform,
  canResizeIn,
  commitTransform,
  startTransform,
  transformTo,
} from './resizing';
import { useFingers } from './use-fingers';
import { useCoarsePointer, usePhoneLayout } from './use-media-query';
import { useViewer, viewer } from './viewer';

type Boxes = readonly (Area | null)[];

/** A handle's visible side on the screen, in CSS pixels at any zoom. */
const HANDLE_SIZE = 8;

/** The side a handle takes the pointer in, in CSS pixels: past a fingertip's 44 on a touch screen. */
const HIT_SIZE = { mouse: 14, touch: 48 } as const;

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

/** A handle's place along one axis of a box: its start, its end, or the middle. */
function axis(start: number, end: number, before: boolean, after: boolean) {
  if (before) return start;
  return after ? end + 1 : (start + end + 1) / 2;
}

/** Where `handle` sits on `box`, in panel pixels: a corner, or the middle of an edge. */
function handlePoint(box: Area, handle: Handle) {
  return {
    left: axis(box.x1, box.x2, handle.includes('w'), handle.includes('e')),
    top: axis(box.y1, box.y2, handle.includes('n'), handle.includes('s')),
  };
}

interface Gesture {
  readonly handle: Handle;
  readonly base: Area;
  readonly clientX: number;
  readonly clientY: number;
}

const percent = (after: number, before: number) => `${Math.round((after / before) * 100)}%`;

/** W and H in pixels and against the size before, and X and Y. */
function Readout({
  from,
  to,
  scale,
}: {
  readonly from: Area;
  readonly to: Area;
  readonly scale: number;
}) {
  const before = boxSize(from);
  const after = boxSize(to);
  return (
    <div
      aria-label="Transform"
      className="absolute origin-top-left rounded-md bg-popover/90 px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-popover-foreground tabular-nums shadow"
      style={{ left: to.x1, top: to.y2 + 1 + 14 / scale, transform: `scale(${1 / scale})` }}
    >
      W {after.width} px {percent(after.width, before.width)} · H {after.height} px{' '}
      {percent(after.height, before.height)} · X {to.x1} · Y {to.y1}
    </div>
  );
}

const isTyping = (event: Event) =>
  event.target instanceof Element && event.target.closest('input, textarea') !== null;

/**
 * The keys of the selection box: Ctrl or Cmd with T shows the readout, or hides it; during a drag,
 * Enter commits it at once and Esc cancels it. They change nothing when there is nothing to change.
 */
function useTransformKeys(
  boxes: Boxes,
  gesture: { current: Gesture | undefined },
  toggleReadout: () => void
) {
  const latest = useRef({ boxes, toggleReadout });
  useEffect(() => {
    latest.current = { boxes, toggleReadout };
  });
  useEffect(() => {
    const keyAction = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === 't' && canResizeIn(viewer.getState()))
        return latest.current.toggleReadout;
      if (!gesture.current) return undefined;
      if (event.key === 'Enter') return () => void commitTransform(latest.current.boxes);
      return event.key === 'Escape' ? cancelTransform : undefined;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const action = isTyping(event) ? undefined : keyAction(event);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === 'Escape') gesture.current = undefined;
      action();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [gesture]);
}

/**
 * The selected element's or group's box with eight handles, as in Figma or Canva: dragging one
 * resizes the selection and commits one edit on release. A corner scales both axes, keeping the
 * aspect ratio unless Shift is held, an edge one axis, and Alt scales from the centre. The band
 * cannot rotate, so there is no rotation. On a touch screen the handles take a fingertip, and a
 * drag that starts on one resizes rather than pans.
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
  const [readoutShown, setReadoutShown] = useState(false);
  const selected = useViewer((s) => s.view.selected);
  const transform = useViewer((s) => s.view.transform);
  const resizable = useViewer(canResizeIn);
  const phone = usePhoneLayout();
  const touch = useCoarsePointer() || phone;
  const fingers = useFingers(() => {
    if (!gesture.current) return;
    gesture.current = undefined;
    cancelTransform();
  });
  useTransformKeys(boxes, gesture, () => setReadoutShown((shown) => !shown));
  const from = selectionBox(boxes, selected);
  const box = transform?.to ?? from;
  if (!resizable || !box || !from) return null;

  const begin = (event: PointerEvent<HTMLElement>, handle: Handle) => {
    if (event.button !== 0 || fingers() > 1) return;
    event.stopPropagation();
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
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
    const modifiers = { keepAspect: !event.shiftKey, fromCentre: event.altKey };
    transformTo(draggedBox(at.base, at.handle, offset, modifiers));
  };
  const end = () => {
    if (!gesture.current) return;
    gesture.current = undefined;
    void commitTransform(boxes);
  };
  const cancel = () => {
    gesture.current = undefined;
    cancelTransform();
  };
  const hit = (touch ? HIT_SIZE.touch : HIT_SIZE.mouse) / scale;
  const mark = HANDLE_SIZE / scale;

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
            className="pointer-events-auto absolute grid touch-none place-items-center"
            style={{
              left: point.left - hit / 2,
              top: point.top - hit / 2,
              width: hit,
              height: hit,
              cursor: CURSORS[handle],
            }}
            onPointerDown={(event) => begin(event, handle)}
            onPointerMove={follow}
            onPointerUp={end}
            onPointerCancel={cancel}
          >
            <span
              className="border-sky-400 bg-white"
              style={{ width: mark, height: mark, borderWidth: 1 / scale }}
            />
          </button>
        );
      })}
      {transform || readoutShown ? (
        <Readout from={transform?.from ?? from} to={box} scale={scale} />
      ) : null}
    </div>
  );
}
