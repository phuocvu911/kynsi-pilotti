import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, formatDay, today } from "@/lib/day";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

// Picks a day up to today.
export function DayPicker({
  headingId,
  day,
  onChange,
}: {
  headingId: string;
  day: string;
  onChange: (day: string) => void;
}) {
  const lastDay = today();
  const arrowClass = "size-12 shrink-0 rounded-xl border-input bg-card";
  return (
    <div className="flex flex-col gap-3">
      <h2 id={headingId} aria-live="polite" className="text-center text-lg font-medium">
        {formatDay(day)}
      </h2>
      <div className="@container">
        {/* With large text the date takes a row of its own, above the arrows. */}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="outline"
            aria-label="Previous day"
            className={arrowClass}
            onClick={() => onChange(addDays(day, -1))}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </Button>
          <Input
            type="date"
            aria-label="Day"
            value={day}
            max={lastDay}
            required
            className={cn(
              inputClass,
              "min-w-0 flex-1 px-[8px] text-center @max-[12rem]:-order-1 @max-[12rem]:basis-full",
            )}
            onChange={(event) => {
              const next = event.target.value;
              // It is empty while a date is being typed.
              if (next !== "" && next !== day && next <= lastDay) onChange(next);
            }}
          />
          <Button
            variant="outline"
            aria-label="Next day"
            disabled={day >= lastDay}
            className={arrowClass}
            onClick={() => onChange(addDays(day, 1))}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
