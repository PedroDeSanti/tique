import { useEffect, useRef } from 'react';

/**
 * Counts the fingers on the page and calls `onSecondFinger` as soon as a second one lands, before
 * anything else hears of it: one finger edits, two pan the stage, so an edit a finger started gives
 * way. Gives back how many fingers are down.
 */
export function useFingers(onSecondFinger: () => void): () => number {
  const fingers = useRef(new Set<number>());
  const latest = useRef(onSecondFinger);
  useEffect(() => {
    latest.current = onSecondFinger;
  });
  useEffect(() => {
    const down = fingers.current;
    const land = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      down.add(event.pointerId);
      if (down.size === 2) latest.current();
    };
    const lift = (event: PointerEvent) => down.delete(event.pointerId);
    window.addEventListener('pointerdown', land, { capture: true });
    window.addEventListener('pointerup', lift, { capture: true });
    window.addEventListener('pointercancel', lift, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', land, { capture: true });
      window.removeEventListener('pointerup', lift, { capture: true });
      window.removeEventListener('pointercancel', lift, { capture: true });
    };
  }, []);
  return () => fingers.current.size;
}
