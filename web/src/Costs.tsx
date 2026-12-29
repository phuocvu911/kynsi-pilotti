import { useRef, useState } from "react";
import { fetchCosts, type Cost } from "@/api";
import { CostForm } from "@/CostForm";
import { Button } from "@/components/ui/button";
import { formatDate, formatMonth, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { formatPercentage } from "@/lib/percent";
import { cardClass } from "@/lib/styles";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { ScreenHeading } from "@/ScreenHeading";
import { useMonth } from "@/useMonth";

// What the salon paid for in a month.
export function Costs({
  focusOnOpen,
  confirmLeaving,
  onUnsavedChange,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean) => void;
  onLoginEnded: () => void;
}) {
  const { thisMonth, month, changeMonth, data, dataFailed, updating, reload, retry, changed } =
    useMonth(fetchCosts, onLoginEnded);
  // One form at a time, so that only one can hold something unsaved.
  const [openForm, setOpenForm] = useState<"new" | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  function toggle(form: "new") {
    if (sending || !confirmLeaving()) return;
    setDone(null);
    setOpenForm((previous) => (previous === form ? null : form));
  }

  function handleSaved(day: string) {
    const savedMonth = day.slice(0, 7);
    setOpenForm(null);
    setDone(savedMonth === month ? "Saved" : `Saved in ${formatMonth(savedMonth)}`);
    // The form is gone.
    statusRef.current?.focus();
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Costs</ScreenHeading>
      <section aria-labelledby="costs-month" className={cardClass}>
        <MonthPicker
          id="costs-month"
          month={month}
          lastMonth={thisMonth}
          disabled={sending}
          onChange={(next) => {
            if (!confirmLeaving()) return;
            setOpenForm(null);
            setDone(null);
            changeMonth(next);
          }}
        >
          {month === thisMonth && (
            <p className="text-sm text-muted-foreground">So far this month</p>
          )}
        </MonthPicker>
        {data === "loading" && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        {data === "failed" && (
          <>
            <p role="alert">
              The costs can’t be shown right now. Check your connection, or try again in a moment.
            </p>
            <Button className="h-12 w-full rounded-xl text-base" onClick={retry}>
              Try again
            </Button>
          </>
        )}
        {typeof data === "object" && (
          <>
            {dataFailed && <OutdatedWarning onRetry={reload} />}
            {/* Stays on the page while empty, or screen readers miss it. */}
            <p role="status" className="text-center text-sm text-muted-foreground empty:-mt-5">
              {updating && "Updating the numbers…"}
            </p>
            {data.length === 0 ? (
              <p className="font-medium">No costs in {formatMonth(month)} yet.</p>
            ) : (
              <CostList costs={data} />
            )}
            <Button
              variant="outline"
              aria-expanded={openForm === "new"}
              disabled={sending}
              focusableWhenDisabled
              className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50"
              onClick={() => toggle("new")}
            >
              {openForm === "new" ? "Close the form" : "Add a cost"}
            </Button>
            {openForm === "new" && (
              <CostForm
                formId="new-cost"
                list={data}
                newDay={month === thisMonth ? today() : `${month}-01`}
                sending={sending}
                onSendingChange={setSending}
                onUnsavedChange={onUnsavedChange}
                onSaved={handleSaved}
                onSent={changed}
                onLoginEnded={onLoginEnded}
              />
            )}
          </>
        )}
        {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
        <p
          ref={statusRef}
          role="status"
          tabIndex={-1}
          className="text-center font-medium outline-none empty:-mt-5"
        >
          {done}
        </p>
      </section>
    </>
  );
}

function CostList({ costs }: { costs: Cost[] }) {
  // Whole cents, so the total is exact.
  const total = costs.reduce((sum, { amountCents }) => sum + amountCents, 0);
  return (
    <>
      <ul role="list" aria-label="Costs" className="-my-3 divide-y">
        {costs.map(({ id, day, name, amountCents, vatBasisPoints }) => (
          <li key={id} className="flex flex-col gap-1 py-3">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="grow basis-16 text-lg font-medium wrap-anywhere">{name}</span>{" "}
              <span className="ml-auto shrink-0 text-lg font-semibold tabular-nums">
                {formatEuros(amountCents)}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              {formatDate(day)} · VAT {formatPercentage(vatBasisPoints)}
            </p>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
        <span className="font-medium">Total with VAT</span>{" "}
        <span className="ml-auto text-2xl font-semibold tabular-nums">{formatEuros(total)}</span>
      </p>
    </>
  );
}
