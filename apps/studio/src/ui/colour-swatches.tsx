import { ToggleGroup, ToggleGroupItem } from './primitives/toggle-group';

/** A swatch: its name for people, and its colour as CSS reads it. */
export interface Swatch {
  readonly name: string;
  readonly css: string;
}

/**
 * A row of colour swatches, `value` pressed, named `label` for screen readers; picking another
 * hands over its name. A colour of none of them presses none.
 */
export function ColourSwatches({
  swatches,
  value,
  label,
  onPick,
}: {
  readonly swatches: readonly Swatch[];
  readonly value: string | undefined;
  readonly label: string;
  readonly onPick: (name: string) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      value={value ?? ''}
      onValueChange={(name) => {
        if (name !== '') onPick(name);
      }}
      aria-label={label}
      className="flex-wrap gap-1"
    >
      {swatches.map((swatch) => (
        <ToggleGroupItem
          key={swatch.name}
          value={swatch.name}
          aria-label={swatch.name}
          className="h-7 min-w-7 flex-none rounded-md border-l px-0 first:rounded-md last:rounded-md max-md:h-11 max-md:min-w-11"
        >
          <span
            className="size-3.5 rounded-full ring-1 ring-white/20"
            style={{ backgroundColor: swatch.css }}
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
