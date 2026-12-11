import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  fitViewport,
  keepOnStage,
  openCentre,
  panBy,
  pinchViewport,
  wheelIntent,
  zoomAt,
  type Insets,
  type Point,
  type Size,
  type Viewport,
} from '@/lib/viewport';

/** What a viewport is set up with. */
export interface ViewportOptions {
  /** The content's size in its own pixels. */
  readonly content: Size;
  /**
   * The stage's edges that panels cover, which the fit and the zoom buttons centre away from. New
   * insets, as when the layout changes, return the view to the fit.
   */
  readonly insets: Insets;
}

/** A viewport and the ways to move it. */
export interface ViewportControls {
  /** Where the content is, or `undefined` until the stage is measured. */
  readonly view: Viewport | undefined;
  /** Whether the view follows the fit, as it does until the user moves it. */
  readonly fitted: boolean;
  /** A ref callback for the stage element, which takes the wheel, drags and pinches. */
  readonly attach: (element: HTMLElement | null) => void;
  /** Zooms to `scale` around the open area's centre. */
  readonly zoomTo: (scale: number) => void;
  /** Zooms by `factor` around the open area's centre. */
  readonly zoomBy: (factor: number) => void;
  /** Fits the content again, and follows the fit from then on. */
  readonly fit: () => void;
  /** Whether the Space key last held down dragged the view, so it was not a key press. */
  readonly spaceDragged: () => boolean;
}

const PRIMARY_BUTTON = 0;
const MIDDLE_BUTTON = 1;
const SECONDARY_BUTTON = 2;

const pointOf = (event: PointerEvent | WheelEvent, stage: DOMRect): Point => ({
  x: event.clientX - stage.left,
  y: event.clientY - stage.top,
});

/** Whether `event` starts on a control on the stage, such as a resize handle, that a drag works. */
const startsOnControl = (event: PointerEvent) =>
  event.target instanceof Element && event.target.closest('[data-no-pan]') !== null;

/** Whether `event` is typed into a field, where Space types a space. */
const isTyping = (event: KeyboardEvent) =>
  event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]');

/**
 * Free zoom and pan of fixed-size content on a measured stage: Ctrl or Cmd with the wheel and
 * trackpad pinches zoom at the pointer, the wheel pans, and so do Space-drag, middle- and
 * right-drag, except from a control such as a resize handle, and two fingers, which also pinch; one
 * finger is left to edit. The stage offers no context menu. Until the user moves it, the view follows the fit.
 */
export function useViewport({ content, insets }: ViewportOptions): ViewportControls {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [stage, setStage] = useState<Size | undefined>(undefined);
  const [userView, setUserView] = useState<{ view: Viewport; insets: Insets } | undefined>(
    undefined
  );
  const placed = userView?.insets === insets ? userView.view : undefined;
  const spaceHeld = useRef(false);
  const draggedWithSpace = useRef(false);

  const fitted = stage === undefined ? undefined : fitViewport(stage, content, insets);
  const view =
    stage === undefined ? undefined : placed ? keepOnStage(placed, stage, content) : fitted;
  const latest = useRef({ view, stage, content, insets });
  useLayoutEffect(() => {
    latest.current = { view, stage, content, insets };
  });

  const move = useCallback((step: (from: Viewport, stage: Size) => Viewport) => {
    const { view: from, stage: size } = latest.current;
    if (!from || !size) return;
    const next = keepOnStage(step(from, size), size, latest.current.content);
    latest.current = { ...latest.current, view: next };
    setUserView({ view: next, insets: latest.current.insets });
  }, []);

  useEffect(() => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setStage({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  useEffect(() => {
    if (!element) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = pointOf(event, element.getBoundingClientRect());
      move((from, size) => {
        const intent = wheelIntent(event, size);
        return intent.kind === 'zoom'
          ? zoomAt(from, at, from.scale * intent.factor)
          : panBy(from, intent.dx, intent.dy);
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [element, move]);

  useEffect(() => {
    if (!element) return undefined;
    const pointers = new Map<number, Point>();
    const touches = new Map<number, Point>();
    let pinch: { start: Viewport; from: [Point, Point] } | undefined;
    const fingers = (): [Point, Point] | undefined => {
      const [first, second, third] = pointers.values();
      return first && second && !third ? [first, second] : undefined;
    };
    const beginPinch = () => {
      const { view: start } = latest.current;
      const from = fingers();
      pinch = from && start ? { start, from } : undefined;
    };
    const pans = (event: PointerEvent) =>
      !startsOnControl(event) &&
      (event.button === MIDDLE_BUTTON ||
        event.button === SECONDARY_BUTTON ||
        (event.button === PRIMARY_BUTTON && spaceHeld.current));
    const isTouch = (event: PointerEvent) => event.pointerType === 'touch';
    const panWithFingers = (event: PointerEvent) => {
      touches.set(event.pointerId, pointOf(event, element.getBoundingClientRect()));
      if (touches.size < 2) return;
      event.preventDefault();
      if (event.isTrusted) element.setPointerCapture(event.pointerId);
      for (const [id, at] of touches) pointers.set(id, at);
      beginPinch();
    };
    const onDown = (event: PointerEvent) => {
      if (isTouch(event)) {
        panWithFingers(event);
        return;
      }
      if (!pans(event)) return;
      event.preventDefault();
      if (event.isTrusted) element.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, pointOf(event, element.getBoundingClientRect()));
      if (spaceHeld.current) draggedWithSpace.current = true;
      beginPinch();
    };
    const onMove = (event: PointerEvent) => {
      if (touches.has(event.pointerId))
        touches.set(event.pointerId, pointOf(event, element.getBoundingClientRect()));
      const last = pointers.get(event.pointerId);
      if (!last) return;
      const now = pointOf(event, element.getBoundingClientRect());
      pointers.set(event.pointerId, now);
      const to = fingers();
      if (pinch && to) {
        const { start, from } = pinch;
        move(() => pinchViewport(start, from, to));
      } else move((from) => panBy(from, now.x - last.x, now.y - last.y));
    };
    const onUp = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      if (!pointers.delete(event.pointerId)) return;
      if (isTouch(event) && touches.size < 2) for (const id of touches.keys()) pointers.delete(id);
      beginPinch();
    };
    const holdBackMenu = (event: MouseEvent) => event.preventDefault();
    element.addEventListener('pointerdown', onDown);
    element.addEventListener('contextmenu', holdBackMenu);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerup', onUp);
    element.addEventListener('pointercancel', onUp);
    return () => {
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('contextmenu', holdBackMenu);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
    };
  }, [element, move]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.repeat || isTyping(event)) return;
      spaceHeld.current = true;
      draggedWithSpace.current = false;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') spaceHeld.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const zoomTo = useCallback(
    (scale: number) =>
      move((from, size) => zoomAt(from, openCentre(size, latest.current.insets), scale)),
    [move]
  );
  const zoomBy = useCallback(
    (factor: number) =>
      move((from, size) =>
        zoomAt(from, openCentre(size, latest.current.insets), from.scale * factor)
      ),
    [move]
  );

  return {
    view,
    fitted: placed === undefined,
    attach: setElement,
    zoomTo,
    zoomBy,
    fit: () => setUserView(undefined),
    spaceDragged: () => draggedWithSpace.current,
  };
}
