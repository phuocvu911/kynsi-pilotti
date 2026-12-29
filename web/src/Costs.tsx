import { Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { fetchCosts, removeCost, type Cost } from "@/api";
import { CostForm } from "@/CostForm";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { formatDate, formatMonth, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { formatPercentage } from "@/lib/percent";
import { amountClass, cardClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { SavedPanel } from "@/SavedPanel";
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
  onUnsavedChange: (unsaved: boolean, question?: string) => void;
  onLoginEnded: () => void;
}) {
  const { thisMonth, month, changeMonth, data, dataFailed, updating, reload, retry, changed } =
    useMonth(fetchCosts, onLoginEnded);
  // One form at a time, so that only one can hold something unsaved. A cost is kept as it was
  // when its form was opened, to keep the form on the screen if the list loses it.
  const [openForm, setOpenForm] = useState<Cost | "new" | null>(null);
  const [sending, setSending] = useState(false);
  // What the last thing done came to.
  const [done, setDone] = useState<ReactNode>(null);
  // A removal that got no answer.
  const [removing, setRemoving] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  const openId = typeof openForm === "object" ? openForm?.id : undefined;

  if (removing && typeof data === "object" && !data.some((cost) => cost.id === removing)) {
    setRemoving(null);
    setDone("Removed");
    // Saving its form would bring the cost back.
    if (openId === removing) setOpenForm(null);
  }

  function toggle(form: Cost | "new") {
    if (sending || !confirmLeaving()) return;
    setDone(null);
    setRemoving(null);
    const same = form === "new" ? openForm === "new" : openId === form.id;
    setOpenForm(same ? null : form);
  }

  function handleSaved({ name, day, amountCents }: Cost) {
    const savedMonth = day.slice(0, 7);
    setDone(
      <SavedPanel title={openForm === "new" ? "All done, it’s in!" : "Saved, looking good!"}>
        {name}, <span className={amountClass}>{formatEuros(amountCents)}</span>
        {savedMonth !== month && ` in ${formatMonth(savedMonth)}`}
      </SavedPanel>,
    );
    setOpenForm(null);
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
      if (openId === cost.id) setOpenForm(null);
      setDone("Removed");
      // The button that had the focus is gone.
      statusRef.current?.focus();
    }
  }

  const formProps = {
    sending,
    onSendingChange: (next: boolean) => {
      setSending(next);
      // A save makes an earlier removal without an answer old news: the list must not settle it
      // while the save is on its way, or after.
      if (next) setRemoving(null);
    },
    onUnsavedChange,
    onSaved: handleSaved,
    onFocusLost: () => statusRef.current?.focus(),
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
            setOpenForm(null);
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
            {data.length === 0 && (
              <p className="font-medium">No costs in {formatMonth(month)} yet.</p>
            )}
            {(data.length > 0 || openId !== undefined) && (
              <CostList
                costs={data}
                opened={typeof openForm === "object" ? openForm : null}
                sending={sending}
                onToggle={toggle}
                onRemove={(cost) => void handleRemove(cost)}
                renderForm={(cost) => (
                  <CostForm
                    formId={`cost-${cost.id}`}
                    cost={cost}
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
                newDay={month === thisMonth ? today() : `${month}-01`}
                {...formProps}
              />
            )}
          </>
        )}
        {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
        <div
          ref={statusRef}
          role="status"
          tabIndex={-1}
          className="text-center font-medium outline-none empty:-mt-5"
        >
          {done}
        </div>
      </section>
    </>
  );
}

const describe = ({ name, day, amountCents }: Cost) =>
  `${name}, ${formatDate(day)}, ${formatEuros(amountCents)}`;

function CostList({
  costs,
  opened,
  sending,
  onToggle,
  onRemove,
  renderForm,
}: {
  costs: Cost[];
  // The cost whose form is open.
  opened: Cost | null;
  sending: boolean;
  onToggle: (cost: Cost) => void;
  onRemove: (cost: Cost) => void;
  renderForm: (cost: Cost) => ReactNode;
}) {
  // Whole cents, so the total is exact.
  const total = costs.reduce((sum, { amountCents }) => sum + amountCents, 0);
  // The list can arrive without it, such as after a change of its day that got no answer. Its form
  // must not close, so it is shown above the others, and is not counted.
  const missing = opened && !costs.some(({ id }) => id === opened.id) ? opened : null;
  return (
    <>
      <ul role="list" aria-label="Costs" className="-my-3 divide-y">
        {(missing ? [missing, ...costs] : costs).map((cost) => {
          const { id, day, name, amountCents, vatBasisPoints } = cost;
          const open = opened?.id === id;
          return (
            <li key={id} className="flex flex-col gap-1 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-lg">
                <span className="grow basis-16 font-medium wrap-anywhere">{name}</span>{" "}
                {cost !== missing && (
                  <span className={cn("ml-auto shrink-0 font-semibold tabular-nums", amountClass)}>
                    {formatEuros(amountCents)}
                  </span>
                )}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p className="grow basis-24 text-sm text-muted-foreground">
                  {cost === missing ? (
                    "Not in this month’s list now."
                  ) : (
                    <>
                      <span className="block">{formatDate(day)}</span>
                      <span className="block">VAT {formatPercentage(vatBasisPoints)}</span>
                    </>
                  )}
                </p>
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    aria-label={`Change ${describe(cost)}`}
                    aria-expanded={open}
                    disabled={sending}
                    focusableWhenDisabled
                    className="h-11 rounded-xl border-input bg-card px-4 text-base aria-disabled:opacity-50"
                    onClick={() => onToggle(cost)}
                  >
                    {open ? "Close" : "Change"}
                  </Button>
                  {cost !== missing && (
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
                  )}
                </div>
              </div>
              {open && <div className="pt-3">{renderForm(cost)}</div>}
            </li>
          );
        })}
      </ul>
      {costs.length > 0 && (
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
          <span className="font-medium">Total with VAT</span>{" "}
          <span className={totalClass}>{formatEuros(total)}</span>
        </p>
      )}
    </>
  );
}
