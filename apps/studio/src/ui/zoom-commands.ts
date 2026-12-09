/**
 * The zoom commands the zoom menu lists and the keyboard runs, so that the key a menu item shows
 * is the key that does it.
 *
 * @module
 */

import type { ViewportControls } from './use-viewport';

/** How much one zoom in or out scales the view. */
const ZOOM_STEP = 1.25;

const PRESET_SCALES = [1, 2, 3, 4, 8] as const;

export interface ZoomCommand {
  readonly label: string;
  /** The key the menu shows beside the label. */
  readonly shortcut: string;
  /** The `KeyboardEvent.key` values that run the command. */
  readonly keys: readonly string[];
  readonly run: (viewport: ViewportControls) => void;
}

const presetCommand = (scale: number): ZoomCommand => ({
  label: `${scale * 100}%`,
  shortcut: String(scale),
  keys: [String(scale)],
  run: (viewport) => viewport.zoomTo(scale),
});

export const FIT_COMMAND: ZoomCommand = {
  label: 'Zoom to fit',
  shortcut: '0',
  keys: ['0'],
  run: (viewport) => viewport.fit(),
};

export const PRESET_COMMANDS: readonly ZoomCommand[] = PRESET_SCALES.map(presetCommand);

export const STEP_COMMANDS: readonly ZoomCommand[] = [
  {
    label: 'Zoom in',
    shortcut: '+',
    keys: ['+', '='],
    run: (viewport) => viewport.zoomBy(ZOOM_STEP),
  },
  {
    label: 'Zoom out',
    shortcut: '−',
    keys: ['-'],
    run: (viewport) => viewport.zoomBy(1 / ZOOM_STEP),
  },
];

export const ZOOM_COMMANDS: readonly ZoomCommand[] = [
  FIT_COMMAND,
  ...PRESET_COMMANDS,
  ...STEP_COMMANDS,
];

/** The zoom command `key` runs, if any. */
export function zoomCommandFor(key: string): ZoomCommand | undefined {
  return ZOOM_COMMANDS.find((command) => command.keys.includes(key));
}
