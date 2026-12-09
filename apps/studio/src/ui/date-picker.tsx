import { useState } from 'react';

import { dayOf } from '@/lib/viewer-store';

import { CalendarBlank } from './icons';
import { Button } from './primitives/button';
import { Calendar } from './primitives/calendar';
import { Popover, PopoverContent, PopoverTrigger } from './primitives/popover';
import { cn } from './primitives/utils';

const FIRST_YEAR = new Date(2000, 0, 1);
const LAST_YEAR = new Date(2099, 11, 31);

/** The local midnight of a `YYYY-MM-DD` day. */
function dateOf(day: string): Date {
  const [year = 2000, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

const label = (day: string) =>
  dateOf(day).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const monthName = (month: Date) => month.toLocaleDateString('en-GB', { month: 'short' });

/** A `YYYY-MM-DD` day picked on a calendar that opens from a button. */
export function DatePicker({
  day,
  onChange,
  disabled,
  className,
}: {
  readonly day: string;
  readonly onChange: (day: string) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label="Date"
          disabled={disabled}
          className={cn(
            'min-w-0 justify-start gap-2 px-2.5 font-mono font-normal tabular-nums',
            className
          )}
        >
          <CalendarBlank className="text-muted-foreground" />
          {label(day)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto overflow-hidden p-0">
        <Calendar
          mode="single"
          required
          captionLayout="dropdown"
          startMonth={FIRST_YEAR}
          endMonth={LAST_YEAR}
          weekStartsOn={1}
          formatters={{ formatMonthDropdown: monthName }}
          selected={dateOf(day)}
          defaultMonth={dateOf(day)}
          onSelect={(date: Date) => {
            onChange(dayOf(date));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
