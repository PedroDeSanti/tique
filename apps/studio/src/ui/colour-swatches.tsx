import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';
import { cn } from './primitives/utils';

/** A swatch: its name for people, and its colour as CSS reads it. */
interface Swatch {
  readonly name: string;
  readonly color: string;
}

/**
 * A row of colour swatches, `value` pressed, named `label` for screen readers; picking another
 * hands it over. A colour of none of them presses none. `compact` swatches are small and round.
 */
export function ColourSwatches<T extends Swatch>({
  swatches,
  value,
  label,
  compact = false,
  onPick,
}: {
  readonly swatches: readonly T[];
  readonly value: T | undefined;
  readonly label: string;
  readonly compact?: boolean;
  readonly onPick: (swatch: T) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant={compact ? 'default' : 'outline'}
      value={value?.name ?? ''}
      onValueChange={(name) => {
        const picked = swatches.find((swatch) => swatch.name === name);
        if (picked) onPick(picked);
      }}
      aria-label={label}
      className={cn('flex-wrap', compact ? 'justify-center gap-0.5' : 'gap-1')}
    >
      {swatches.map((swatch) => (
        <ToggleGroupItem
          key={swatch.name}
          value={swatch.name}
          aria-label={swatch.name}
          className={
            compact
              ? 'h-6 min-w-6 flex-none rounded-full p-1 first:rounded-full last:rounded-full'
              : 'h-7 min-w-7 flex-none rounded-md border-l px-0 first:rounded-md last:rounded-md max-md:h-11 max-md:min-w-11'
          }
        >
          <span
            className={cn(
              'size-3.5 rounded-full ring-1',
              compact ? 'ring-white/30' : 'ring-white/20'
            )}
            style={{ backgroundColor: swatch.color }}
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
