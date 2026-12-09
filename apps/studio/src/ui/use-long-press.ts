import { useRef, type MouseEvent, type PointerEvent } from 'react';

/** How long a finger rests on an element before it counts as a long press. */
const LONG_PRESS_MS = 500;

/** What {@link useLongPress} gives an element. */
export interface LongPress {
  /** The pointer and context-menu handlers to spread on the element. */
  readonly handlers: {
    readonly onPointerDown: (event: PointerEvent) => void;
    readonly onPointerUp: () => void;
    readonly onPointerLeave: () => void;
    readonly onPointerCancel: () => void;
    readonly onContextMenu: (event: MouseEvent) => void;
  };
  /** Whether the click now ending was a long press, which then answers `false` until the next. */
  readonly consumeClick: () => boolean;
}

/**
 * Calls `onLongPress` when a finger rests on an element, and holds back the system's context menu
 * there; the element's click handler asks {@link LongPress.consumeClick} to skip its own action.
 */
export function useLongPress(onLongPress: () => void): LongPress {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressedLong = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  const pressLong = () => {
    pressedLong.current = true;
    onLongPress();
  };
  return {
    handlers: {
      onPointerDown: (event) => {
        pressedLong.current = false;
        cancel();
        if (event.pointerType === 'touch') timer.current = setTimeout(pressLong, LONG_PRESS_MS);
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu: (event) => event.preventDefault(),
    },
    consumeClick: () => {
      const wasLong = pressedLong.current;
      pressedLong.current = false;
      return wasLong;
    },
  };
}
