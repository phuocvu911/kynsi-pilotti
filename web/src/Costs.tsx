import { Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { fetchCosts, removeCost, type Cost } from "@/api";
import { CostForm } from "@/CostForm";
import { ErrorMessage } from "@/ErrorMessage";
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
  // One form at a time, so that only one can hold something unsaved. A cost is named by its id.
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // The day in the open form when its save got no answer.
  const [unansweredDay, setUnansweredDay] = useState<string | null>(null);
  // A removal that got no answer.
  const [removing, setRemoving] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  const savedText = (day: string) => {
    const savedMonth = day.slice(0, 7);
    return savedMonth === month ? "Saved" : `Saved in ${formatMonth(savedMonth)}`;
  };

  if (typeof data === "object") {
    const gone = (id: string) => !data.some((cost) => cost.id === id);
    if (removing && gone(removing)) {
      setRemoving(null);
      setDone("Removed");
    }
    // A change without an answer has moved its cost to another month.
    if (openForm && openForm !== "new" && unansweredDay && gone(openForm)) {
      setOpenForm(null);
      setDone(savedText(unansweredDay));
    }
  }

  function close() {
    setOpenForm(null);
    setUnansweredDay(null);
  }

  function toggle(form: string) {
    if (sending || !confirmLeaving()) return;
    setDone(null);
    setRemoving(null);
    setUnansweredDay(null);
    setOpenForm((previous) => (previous === form ? null : form));
  }

  function handleSaved(day: string) {
    close();
    setDone(savedText(day));
    // The form is gone.
    statusRef.current?.focus();
  }

  async function handleRemove(cost: Cost) {
    if (sending || !confirm(`Remove ${describe(cost)}?`)) return;
    setSending(true);
    setDone(null);
    setRemoving(null);
    const result = await removeCost(cost.id);
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    changed();
    if (result === "failed") setRemoving(cost.id);
    else {
      if (openForm === cost.id) close();
      setDone("Removed");
      // The button that had the focus is gone.
      statusRef.current?.focus();
    }
  }

  const formProps = {
    sending,
    onSendingChange: setSending,
    onUnsavedChange,
    onSaved: handleSaved,
    onUnanswered: setUnansweredDay,
    onSent: changed,
    onLoginEnded,
  };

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
            close();
            setDone(null);
            setRemoving(null);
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
              <CostList
                costs={data}
                openForm={openForm}
                sending={sending}
                onToggle={toggle}
                onRemove={(cost) => void handleRemove(cost)}
                renderForm={(cost) => (
                  <CostForm
                    formId={`cost-${cost.id}`}
                    cost={cost}
                    list={data}
                    newDay={cost.day}
                    {...formProps}
                  />
                )}
              />
            )}
            {removing && (
              <ErrorMessage>
                Could not confirm that this is removed. Check your connection, then try again.
              </ErrorMessage>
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
                {...formProps}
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

const describe = ({ name, day, amountCents }: Cost) =>
  `${name}, ${formatDate(day)}, ${formatEuros(amountCents)}`;

function CostList({
  costs,
  openForm,
  sending,
  onToggle,
  onRemove,
  renderForm,
}: {
  costs: Cost[];
  openForm: string | null;
  sending: boolean;
  onToggle: (id: string) => void;
  onRemove: (cost: Cost) => void;
  renderForm: (cost: Cost) => ReactNode;
}) {
  // Whole cents, so the total is exact.
  const total = costs.reduce((sum, { amountCents }) => sum + amountCents, 0);
  return (
    <>
      <ul role="list" aria-label="Costs" className="-my-3 divide-y">
        {costs.map((cost) => {
          const { id, day, name, amountCents, vatBasisPoints } = cost;
          const open = openForm === id;
          return (
            <li key={id} className="flex flex-col gap-1 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="grow basis-16 text-lg font-medium wrap-anywhere">{name}</span>{" "}
                <span className="ml-auto shrink-0 text-lg font-semibold tabular-nums">
                  {formatEuros(amountCents)}
                </span>
              </p>
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p className="grow basis-24 text-sm text-muted-foreground">
                  {formatDate(day)} · VAT {formatPercentage(vatBasisPoints)}
                </p>
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    aria-label={`Change ${describe(cost)}`}
                    aria-expanded={open}
                    disabled={sending}
                    focusableWhenDisabled
                    className="h-11 rounded-xl border-input bg-card px-4 text-base aria-disabled:opacity-50"
                    onClick={() => onToggle(id)}
                  >
                    {open ? "Close" : "Change"}
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`Remove ${describe(cost)}`}
                    disabled={sending}
                    focusableWhenDisabled
                    className="size-11 rounded-xl text-muted-foreground aria-disabled:opacity-50"
                    onClick={() => onRemove(cost)}
                  >
                    <Trash2 aria-hidden="true" className="size-5" />
                  </Button>
                </div>
              </div>
              {open && <div className="pt-3">{renderForm(cost)}</div>}
            </li>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
        <span className="font-medium">Total with VAT</span>{" "}
        {/* Smaller when the text is so large that the amount would not fit a narrow phone. */}
        <span className="ml-auto text-[min(1.5rem,9vw)] font-semibold tabular-nums">
          {formatEuros(total)}
        </span>
      </p>
    </>
  );
}
