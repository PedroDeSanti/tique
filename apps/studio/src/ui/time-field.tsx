import { useState } from 'react';

import { clockOf, parseClock } from '@/lib/viewer-store';

import { Input } from './primitives/input';
import { cn } from './primitives/utils';

/**
 * A 24 h `HH:MM:SS` field, as the firmware keeps time: typing is free, and the time is taken on
 * Enter or when the field loses focus, or dropped when it is not a time of day.
 */
export function TimeField({
  seconds,
  onChange,
  disabled,
  className,
}: {
  readonly seconds: number;
  readonly onChange: (seconds: number) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const commit = () => {
    const parsed = draft === undefined ? undefined : parseClock(draft);
    if (parsed !== undefined) onChange(parsed);
    setDraft(undefined);
  };
  return (
    <Input
      aria-label="Time"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      disabled={disabled}
      value={draft ?? clockOf(seconds)}
      aria-invalid={draft !== undefined && parseClock(draft) === undefined}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(undefined);
      }}
      className={cn('font-mono tabular-nums', className)}
    />
  );
}
