import { CaretDown, CornersOut } from './icons';
import { Hint, IslandButton } from './island';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './primitives/dropdown-menu';
import { useCoarsePointer } from './use-media-query';
import type { ViewportControls } from './use-viewport';
import { FIT_COMMAND, PRESET_COMMANDS, STEP_COMMANDS, type ZoomCommand } from './zoom-commands';

const MENU_ITEM = 'text-[13px] max-md:min-h-11';

/** The button that fits the content again, pressed while the view follows the fit. */
export function FitButton({ controls }: { readonly controls: ViewportControls }) {
  return (
    <Hint label={FIT_COMMAND.label} shortcut={FIT_COMMAND.shortcut}>
      <IslandButton
        aria-label="Fit"
        aria-pressed={controls.fitted}
        className="data-[pressed=true]:bg-accent"
        data-pressed={controls.fitted}
        onClick={controls.fit}
      >
        <CornersOut />
      </IslandButton>
    </Hint>
  );
}

function ZoomItems({
  commands,
  controls,
}: {
  readonly commands: readonly ZoomCommand[];
  readonly controls: ViewportControls;
}) {
  const showsKeys = !useCoarsePointer();
  return commands.map((command) => (
    <DropdownMenuItem
      key={command.label}
      className={MENU_ITEM}
      onSelect={() => command.run(controls)}
    >
      {command.label}
      {showsKeys ? (
        <DropdownMenuShortcut className="font-mono">{command.shortcut}</DropdownMenuShortcut>
      ) : null}
    </DropdownMenuItem>
  ));
}

/** The zoom as a whole percentage, opening the menu of zoom commands. */
export function ZoomMenu({ controls }: { readonly controls: ViewportControls }) {
  const percent = Math.round((controls.view?.scale ?? 1) * 100);
  return (
    <DropdownMenu>
      <Hint label="Zoom">
        <DropdownMenuTrigger asChild>
          <IslandButton
            aria-label={`Zoom ${percent}%`}
            className="w-[4.75rem] justify-between gap-0.5 font-mono text-[12px] text-muted-foreground tabular-nums has-[>svg]:px-2"
            data-testid="zoom"
          >
            {percent}%
            <CaretDown className="size-3" />
          </IslandButton>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent
        side="top"
        align="center"
        collisionPadding={12}
        className="min-w-44 rounded-[12px]"
      >
        <ZoomItems commands={[FIT_COMMAND]} controls={controls} />
        <DropdownMenuSeparator />
        <ZoomItems commands={PRESET_COMMANDS} controls={controls} />
        <DropdownMenuSeparator />
        <ZoomItems commands={STEP_COMMANDS} controls={controls} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Fit and the zoom menu of a viewport. */
export function ZoomControls({ controls }: { readonly controls: ViewportControls }) {
  return (
    <>
      <FitButton controls={controls} />
      <ZoomMenu controls={controls} />
    </>
  );
}
