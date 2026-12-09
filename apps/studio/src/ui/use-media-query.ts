import { useSyncExternalStore } from 'react';

/** The widest viewport laid out as a phone, Tailwind's `max-md`. */
export const PHONE_QUERY = '(max-width: 767px)';

/** Whether a media query matches, updated as it changes. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches
  );
}

/** Whether the main pointer is a finger, where tooltips are not offered. */
export function useCoarsePointer(): boolean {
  return useMediaQuery('(pointer: coarse)');
}

/** Whether the viewport is laid out as a phone. */
export function usePhoneLayout(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
