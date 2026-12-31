import { useEffect, useRef, useState } from "react";
import { ActionsMenu } from "@/ActionsMenu";
import { fetchCosts, removeCost, type Cost } from "@/api";
import { CostForm } from "@/CostForm";
import { ErrorMessage } from "@/ErrorMessage";
import { FormDialog } from "@/FormDialog";
import { Button } from "@/components/ui/button";
import { formatDate, formatMonth, today } from "@/lib/day";
import { dotsId } from "@/lib/dots";
import { formatEuros } from "@/lib/money";
import { formatPercentage } from "@/lib/percent";
import { amountClass, cardClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { SavedPopup, type Saved } from "@/SavedPopup";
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
  // when its form was opened, so its window stays if the list loses it.
  const [openForm, setOpenForm] = useState<Cost | "new" | null>(null);
  const [sending, setSending] = useState(false);
  // What the last thing done came to: a removal, or what the pop-up says about a save.
  const [done, setDone] = useState<Saved | "Removed" | null>(null);
  // A removal that got no answer.
  const [removing, setRemoving] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // The changed cost that was saved last, and one that was moved to another month.
  const savedIdRef = useRef<string | null>(null);
  const movedRef = useRef<string | null>(null);
  // A moved cost leaves the list when it is loaded again, and its dots, which had the focus, go.
  useEffect(() => {
    const moved = movedRef.current;
    if (!moved || typeof data !== "object" || data.some(({ id }) => id === moved)) return;
    movedRef.current = null;
    if (document.activeElement === document.body) savedRef.current?.focus({ preventScroll: true });
  }, [data]);

  const changing = typeof openForm === "object" ? openForm : null;
  // Saving it would bring it back, so its window says that it is gone.
  const changingIsGone =
    changing !== null && typeof data === "object" && !data.some(({ id }) => id === changing.id);

  if (removing && typeof data === "object" && !data.some((cost) => cost.id === removing)) {
    setRemoving(null);
    setDone("Removed");
  }

  function toggle(form: Cost | "new") {
    if (sending || !confirmLeaving()) return;
    setDone(null);
    setRemoving(null);
    savedIdRef.current = null;
    const same = form === "new" ? openForm === "new" : changing?.id === form.id;
    setOpenForm(same ? null : form);
  }

  function handleSaved({ id, name, day, amountCents }: Cost) {
    const savedMonth = day.slice(0, 7);
    setDone({
      title: openForm === "new" ? "All done, it’s in!" : "Saved, looking good!",
      text: (
        <>
          {name}, <span className={amountClass}>{formatEuros(amountCents)}</span>
          {savedMonth !== month && ` in ${formatMonth(savedMonth)}`}
        </>
      ),
    });
    setOpenForm(null);
    // A change's window gives the focus back to the row's dots. A new cost's form is just gone.
    if (changing) {
      savedIdRef.current = id;
      if (savedMonth !== month) movedRef.current = id;
    } else addRef.current?.focus();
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
            {data.length > 0 && (
              <CostList
                costs={data}
                sending={sending}
                onChange={toggle}
                onRemove={(cost) => void handleRemove(cost)}
              />
            )}
            {removing && (
              <ErrorMessage>
                Could not confirm that this is removed. Check your connection, then try again.
              </ErrorMessage>
            )}
            <Button
              ref={addRef}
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
                onFocusLost={() => statusRef.current?.focus()}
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
          {done === "Removed" && done}
        </p>
      </section>
      <SavedPopup ref={savedRef} message={typeof done === "object" ? done : null} />
      {changing && (
        <FormDialog
          key={changing.id}
          title={`Change ${changing.name}`}
          busy={sending}
          onClose={() => toggle(changing)}
          // The dots are gone if the list has lost the cost. Then a message has the focus.
          returnFocus={() => {
            const dots = document.getElementById(dotsId("cost", changing.id));
            if (dots) return dots;
            if (savedIdRef.current !== changing.id) return statusRef.current;
            // The message is out of sight, so the page must not scroll to it.
            savedRef.current?.focus({ preventScroll: true });
            return null;
          }}
        >
          {/* Stays while empty, or screen readers miss it. The margin undoes the gap. */}
          <div aria-live="polite" className="empty:-mt-4">
            {changingIsGone && <p className="font-medium">Not in this month’s list now.</p>}
          </div>
          <CostForm
            formId={`cost-${changing.id}`}
            cost={changing}
            newDay={changing.day}
            // The window says where the focus goes.
            onFocusLost={() => {}}
            {...formProps}
          />
        </FormDialog>
      )}
    </>
  );
}

const describe = ({ name, day, amountCents }: Cost) =>
  `${name}, ${formatDate(day)}, ${formatEuros(amountCents)}`;

function CostList({
  costs,
  sending,
  onChange,
  onRemove,
}: {
  costs: Cost[];
  sending: boolean;
  onChange: (cost: Cost) => void;
  onRemove: (cost: Cost) => void;
}) {
  // Whole cents, so the total is exact.
  const total = costs.reduce((sum, { amountCents }) => sum + amountCents, 0);
  return (
    <>
      <ul role="list" aria-label="Costs" className="-my-3 divide-y">
        {costs.map((cost) => {
          const { id, day, name, amountCents, vatBasisPoints } = cost;
          return (
            <li key={id} className="flex flex-col gap-1 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-lg">
                <span className="grow basis-16 font-medium wrap-anywhere">{name}</span>{" "}
                <span className={cn("ml-auto shrink-0 font-semibold tabular-nums", amountClass)}>
                  {formatEuros(amountCents)}
                </span>
              </p>
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p className="grow basis-24 text-sm text-muted-foreground">
                  <span className="block">{formatDate(day)}</span>
                  <span className="block">VAT {formatPercentage(vatBasisPoints)}</span>
                </p>
                <div className="ml-auto">
                  <ActionsMenu
                    id={dotsId("cost", cost.id)}
                    label={`Actions for ${describe(cost)}`}
                    disabled={sending}
                    actions={[
                      { label: "Change", onSelect: () => onChange(cost) },
                      { label: "Remove", destructive: true, onSelect: () => onRemove(cost) },
                    ]}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
        <span className="font-medium">Total with VAT</span>{" "}
        <span className={totalClass}>{formatEuros(total)}</span>
      </p>
    </>
  );
}
