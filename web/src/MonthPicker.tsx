import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Button } from "@/components/ui/button";
import { addMonths, formatMonth } from "@/lib/day";

const arrowClass = "size-12 shrink-0 rounded-xl border-input bg-card aria-disabled:opacity-50";

// The month a screen shows, with arrows to other months and notes about it below.
export function MonthPicker({
  id,
  month,
  lastMonth,
  disabled = false,
  headingRef,
  onChange,
  children,
}: {
  // For the heading, which names the section.
  id: string;
  month: string;
  lastMonth: string;
  disabled?: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  onChange: (month: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="@container">
      {/* With large text the month takes a row of its own, above the arrows. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="outline"
          aria-label="Previous month"
          disabled={disabled}
          focusableWhenDisabled
          className={arrowClass}
          onClick={() => onChange(addMonths(month, -1))}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Button>
        <div className="min-w-0 flex-1 text-center @max-[12rem]:-order-1 @max-[12rem]:basis-full">
          <h2
            ref={headingRef}
            id={id}
            tabIndex={-1}
            aria-live="polite"
            className="text-lg font-medium outline-none"
          >
            {formatMonth(month)}
          </h2>
          {children}
        </div>
        <Button
          variant="outline"
          aria-label="Next month"
          disabled={disabled || month >= lastMonth}
          focusableWhenDisabled
          className={arrowClass}
          onClick={() => onChange(addMonths(month, 1))}
        >
          <ChevronRight aria-hidden="true" className="size-5" />
        </Button>
      </div>
    </div>
  );
}
