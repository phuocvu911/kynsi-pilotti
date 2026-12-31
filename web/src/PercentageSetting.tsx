import { Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import type { Percentage } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { FormDialog } from "@/FormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, addMonths, formatDate, formatMonth, today } from "@/lib/day";
import { formatPercentage, inputToBasisPoints, percentageAction } from "@/lib/percent";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { monthInAddress } from "@/useMonth";

const errorMessages = {
  percentage: "Not saved. Enter a percentage from 0 to 100, like 50 or 55,5.",
  from: "Not saved. Choose the day it starts, in 2000 or later.",
  saving: "Could not confirm that this is saved. Check your connection, then save again.",
  closedSaving: "Not saved. That day is in a closed month.",
  gone: "Not saved. They were removed, and that day is after their last one.",
  closedRemoving: "Not removed. That day is in a closed month.",
  keptRemoving: "Not removed. They were removed, so nothing of theirs can be deleted.",
  removing: "Could not confirm that this is removed. Check your connection, then try again.",
};

// What the percentages are of: an employee's share, or the employer costs.
export type PercentageOf = { employee: string } | "employerCosts";

const words = {
  employee: {
    one: "percentage",
    title: (name: string) => `Percentage for ${name}`,
    list: "Percentages",
    removing: "Sales since then will use the percentage before it, if there is one.",
  },
  employerCosts: {
    one: "employer cost rate",
    title: () => "Employer cost rate",
    list: "Employer cost rates",
    removing: "Months from then on will use the rate before it, if there is one.",
  },
};

const wordsFor = (of: PercentageOf) => words[typeof of === "string" ? of : "employee"];

type Sent = Promise<"ok" | "closed" | "gone" | "kept" | "loggedOut" | "failed">;

interface FormProps {
  of: PercentageOf;
  // Ordered by the day they start.
  list: Percentage[];
  // The day the form starts with, when it is not the first of this month.
  defaultFrom?: string;
  // The month on screen, when saving from an earlier day changes pay that is not shown.
  shown?: { month: string; closedThrough: string | null };
  // Says that the list may be out of date. The window covers the screen's own copy.
  warning?: ReactNode;
  onSave: (percentage: Percentage) => Sent;
  // Left out when none can be deleted.
  onRemove?: (percentage: Percentage) => Sent;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onUnsavedChange: (unsaved: boolean) => void;
  // The server may have changed the percentages, also when its answer got lost.
  onSent: () => void;
  onLoginEnded: () => void;
}

// What to say when saving from a day also changes open months before the one on screen.
function earlierPay(
  from: string,
  list: Percentage[],
  { month, closedThrough }: { month: string; closedThrough: string | null },
): string | null {
  // A year still being typed, or a closed month, which is refused.
  if (from < "2000-01-01") return null;
  const first = from.slice(0, 7);
  if (closedThrough && first <= closedThrough) return null;
  // It counts until the next percentage starts.
  const next = list.find((entry) => entry.from > from);
  const before = addMonths(month, -1);
  const end = next ? addDays(next.from, -1).slice(0, 7) : before;
  const last = end < before ? end : before;
  if (last < first) return null;
  let months = `every month from ${formatMonth(first)} to ${formatMonth(last)}`;
  if (last === first) months = formatMonth(first);
  else if (last === addMonths(first, 1)) months = `${formatMonth(first)} and ${formatMonth(last)}`;
  return `This changes pay from ${formatDate(from)}, including ${months}.`;
}

// The percentage that applies today, and a form in a pop-up window to change it.
export function PercentageSetting({
  open,
  onToggle,
  onClose,
  returnFocus,
  ...formProps
}: FormProps & {
  open: boolean;
  // Left out where the screen opens the form from its own menu, so no button is drawn.
  onToggle?: () => void;
  // It may ask first, and keep the window.
  onClose: () => void;
  // What opened the window, where it was not the button here.
  returnFocus?: () => HTMLElement | null;
}) {
  const formId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { of, list, sending } = formProps;
  const { one } = wordsFor(of);
  const current = list.findLast(({ from }) => from <= today());
  const [first] = list;
  let summary = `No ${one} yet`;
  if (current) {
    summary = `${formatPercentage(current.basisPoints)} since ${formatDate(current.from)}`;
  } else if (first) summary = `No ${one} until ${formatDate(first.from)}`;
  return (
    <div className="flex flex-col gap-4">
      {/* An employee's is indented to line up with their name. */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3",
          typeof of !== "string" && "pl-[1.875rem]",
        )}
      >
        <span className="grow basis-16 text-muted-foreground">{summary}</span>
        {onToggle && (
          <Button
            ref={buttonRef}
            variant="outline"
            aria-haspopup="dialog"
            disabled={sending}
            focusableWhenDisabled
            className="ml-auto h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base aria-disabled:opacity-50"
            onClick={onToggle}
          >
            {percentageAction(list)}
            <span className="sr-only">
              {" "}
              {typeof of === "string" ? one : `${one} for ${of.employee}`}
            </span>
          </Button>
        )}
      </div>
      {open && (
        <FormDialog
          title={wordsFor(of).title(typeof of === "string" ? "" : of.employee)}
          busy={sending}
          onClose={onClose}
          returnFocus={returnFocus ?? (() => buttonRef.current)}
          closeLabel="Close"
        >
          <PercentageForm id={formId} {...formProps} />
        </FormDialog>
      )}
    </div>
  );
}

function PercentageForm({
  id,
  of,
  list,
  defaultFrom,
  shown,
  warning,
  onSave,
  onRemove,
  sending,
  onSendingChange,
  onUnsavedChange,
  onSent,
  onLoginEnded,
}: FormProps & { id: string }) {
  const [percentage, setPercentage] = useState("");
  const [done, setDone] = useState<"Saved" | "Removed" | null>(null);
  const [error, setError] = useState<keyof typeof errorMessages | null>(null);
  const percentageRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const unsaved = sending || percentage.trim() !== "";
  // What the owner has typed as the day it starts, or null while it is as it was.
  const [typedFrom, setTypedFrom] = useState<string | null>(null);
  // A first percentage or rate has to cover the month the owner came to set it for.
  const firstMonth = list.length === 0 ? monthInAddress() : null;

  const startsOn = defaultFrom ?? `${firstMonth ?? today().slice(0, 7)}-01`;
  const earlier = shown && earlierPay(typedFrom ?? startsOn, list, shown);
  const describedBy = [error && `${id}-error`, earlier && `${id}-earlier`].filter(Boolean);

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  // The answer of a form that is gone is not waited for.
  useEffect(() => () => onSendingChange(false), [onSendingChange]);

  async function send(change: () => Sent) {
    onSendingChange(true);
    setDone(null);
    setError(null);
    const result = await change();
    // The owner has left the screen meanwhile.
    if (!statusRef.current) return "left";
    onSendingChange(false);
    if (result === "loggedOut") onLoginEnded();
    else onSent();
    return result;
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const basisPoints = inputToBasisPoints(percentage);
    const from = fromRef.current?.value ?? "";
    setDone(null);
    if (basisPoints === null) {
      setError("percentage");
      percentageRef.current?.focus();
      return;
    }
    // An earlier year is a typing mistake, such as 0026.
    if (from < "2000-01-01") {
      setError("from");
      fromRef.current?.focus();
      return;
    }
    const result = await send(() => onSave({ from, basisPoints }));
    if (result === "ok") {
      setPercentage("");
      setDone("Saved");
    } else if (result === "closed") setError("closedSaving");
    else if (result === "gone") setError("gone");
    else if (result === "failed") setError("saving");
  }

  async function handleRemove(entry: Percentage) {
    if (sending || !onRemove) return;
    const what = `${formatPercentage(entry.basisPoints)} from ${formatDate(entry.from)}`;
    if (!confirm(`Remove ${what}? ${wordsFor(of).removing}`)) return;
    const result = await send(() => onRemove(entry));
    if (result === "ok") {
      setDone("Removed");
      // The button that had the focus is gone.
      statusRef.current?.focus();
    } else if (result === "closed") setError("closedRemoving");
    else if (result === "kept") setError("keptRemoving");
    else if (result === "failed") setError("removing");
  }

  return (
    <form
      id={id}
      noValidate
      className="flex flex-col gap-4 pb-2"
      onChange={() => setDone(null)}
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="flex flex-wrap gap-3">
        <div className="flex w-28 shrink-0 flex-col gap-2">
          <Label htmlFor={`${id}-percentage`}>Percentage</Label>
          <div className="relative">
            <Input
              ref={percentageRef}
              id={`${id}-percentage`}
              value={percentage}
              onChange={(event) => setPercentage(event.target.value)}
              readOnly={sending}
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              aria-invalid={error === "percentage"}
              aria-describedby={error ? `${id}-error` : undefined}
              className={cn(inputClass, "pr-9 text-right tabular-nums")}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
            >
              %
            </span>
          </div>
        </div>
        {/* On a narrow phone the day takes a row of its own, to show all of it. */}
        <div className="flex min-w-0 grow basis-36 flex-col gap-2">
          <Label htmlFor={`${id}-from`}>From</Label>
          <Input
            ref={fromRef}
            id={`${id}-from`}
            type="date"
            readOnly={sending}
            // The first day of a month, because shares and VAT are counted by the month.
            defaultValue={startsOn}
            onChange={(event) => setTypedFrom(event.target.value)}
            aria-invalid={error === "from"}
            aria-describedby={describedBy.join(" ") || undefined}
            className={cn(inputClass, "min-w-0")}
          />
        </div>
      </div>
      {earlier && (
        <p id={`${id}-earlier`} className="font-medium">
          {earlier}
        </p>
      )}
      {error && <ErrorMessage id={`${id}-error`}>{errorMessages[error]}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Sending…" : "Save"}
      </Button>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="text-center font-medium outline-none empty:-mt-4"
      >
        {done}
      </p>
      {warning}
      {list.length > 0 && (
        <ul role="list" aria-label={wordsFor(of).list} className="divide-y border-t">
          {list.toReversed().map((entry) => {
            const what = `${formatPercentage(entry.basisPoints)} from ${formatDate(entry.from)}`;
            return (
              <li key={entry.from} className="flex items-center justify-between gap-3 py-1">
                <span className="tabular-nums">{what}</span>
                {onRemove && (
                  <Button
                    variant="ghost"
                    aria-label={`Remove ${what}`}
                    className="size-11 shrink-0 rounded-xl text-muted-foreground"
                    onClick={() => void handleRemove(entry)}
                  >
                    <Trash2 aria-hidden="true" className="size-5" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
