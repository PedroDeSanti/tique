/**
 * The pointers on the page: one tracker of the fingers down, which the element drag, the resize
 * handles and the stage's pan all consult, and pointer capture.
 *
 * @module
 */

import { useEffect, useRef } from 'react';

import type { Point } from '@/lib/viewport';

const fingers = new Map<number, Point>();
const secondFingerListeners = new Set<() => void>();
let tracking = false;

const place = (event: PointerEvent) =>
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });

function land(event: PointerEvent) {
  if (event.pointerType !== 'touch') return;
  place(event);
  if (fingers.size === 2) for (const listener of secondFingerListeners) listener();
}

function slide(event: PointerEvent) {
  if (fingers.has(event.pointerId)) place(event);
}

const lift = (event: PointerEvent) => fingers.delete(event.pointerId);

/** Counts fingers from now on, in the capture phase, so they are counted before anything hears of them. */
function track() {
  if (tracking) return;
  tracking = true;
  window.addEventListener('pointerdown', land, { capture: true });
  window.addEventListener('pointermove', slide, { capture: true });
  window.addEventListener('pointerup', lift, { capture: true });
  window.addEventListener('pointercancel', lift, { capture: true });
}

/** The fingers on the page by pointer id, where each is in client pixels. */
export function fingersDown(): ReadonlyMap<number, Point> {
  track();
  return fingers;
}

/**
 * Calls `onSecondFinger` as soon as a second finger lands, before anything else hears of it: one
 * finger edits, two pan the stage, so an edit a finger started gives way. Gives back how many
 * fingers are down.
 */
export function useFingers(onSecondFinger: () => void): () => number {
  const latest = useRef(onSecondFinger);
  useEffect(() => {
    latest.current = onSecondFinger;
  });
  useEffect(() => {
    track();
    const listener = () => latest.current();
    secondFingerListeners.add(listener);
    return () => {
      secondFingerListeners.delete(listener);
    };
  }, []);
  return () => fingers.size;
}

/**
 * Sends the rest of `event`'s pointer to `element`, so a drag goes on outside it. Synthetic events,
 * such as tests dispatch, have no live pointer to capture, so only a real one is.
 */
export function captureRealPointer(
  element: Element,
  event: { readonly isTrusted: boolean; readonly pointerId: number }
): void {
  if (event.isTrusted) element.setPointerCapture(event.pointerId);
}
