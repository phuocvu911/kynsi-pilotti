import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { removeCorrection, saveCorrection, type Correction, type Worker } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, addMonths, formatDate } from "@/lib/day";
import { formatEuros, inputToCents } from "@/lib/money";
import { nameOf } from "@/lib/name";
import { amountClass, cardClass, inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const maxCents = 10_000_000;

const nothingTyped = { workerId: "", day: "", takesBack: false, amount: "" };

const firstTryArrived =
  "Not saved. Your first try had arrived after all. Check the list before you save another.";

type Field = "employee" | "day" | "amount";

// The corrections paid in a month. New ones go in the first open month.
export function Corrections({
  corrections,
  workers,
  closedThrough,
  canChange,
  open,
  onToggle,
  onSendingChange,
  onUnsavedChange,
  onSent,
  onLoginEnded,
}: {
  corrections: Correction[];
  workers: Worker[];
  // The newest closed month.
  closedThrough: string;
  canChange: boolean;
  open: boolean;
  // Returns false when the owner chose to keep the form open.
  onToggle: () => boolean;
  onSendingChange: (sending: boolean) => void;
  onUnsavedChange: (unsaved: boolean) => void;
  // The server may have changed the corrections, also when its answer got lost.
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  // Stays the same until the correction is saved, so that sending it again can't pay it twice.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [typed, setTyped] = useState(nothingTyped);
  // A removal that got no answer.
  const [removing, setRemoving] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<"Saved" | "Removed" | null>(null);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const employeeRef = useRef<HTMLSelectElement>(null);
  const dayRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const unsaved = open && (sending || typed.amount.trim() !== "");
  const typedCents = inputToCents(typed.amount);
  const amountCents = typedCents !== null && typed.takesBack ? -typedCents : typedCents;
  const lastDay = addDays(`${addMonths(closedThrough, 1)}-01`, -1);
  const names = new Map(workers.map((worker) => [worker.id, nameOf(worker)]));
  // Nothing of a removed worker is deleted.
  const kept = new Set(workers.filter((worker) => worker.lastDay).map((worker) => worker.id));

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  // The answer got lost, but the list shows that the correction arrived.
  const arrived = sending ? undefined : corrections.find((correction) => correction.id === id);
  if (arrived) {
    const isTyped =
      arrived.workerId === Number(typed.workerId) &&
      arrived.day === typed.day &&
      arrived.amountCents === amountCents;
    if (isTyped || typed.amount.trim() === "") handleSaved();
    else handleFirstTryArrived();
  }
  if (!sending && removing && !corrections.some((correction) => correction.id === removing)) {
    setRemoving(null);
    setError(null);
    setDone("Removed");
  }

  // The owner has changed the form since the try that arrived, so what is typed is a new correction.
  function handleFirstTryArrived() {
    setId(crypto.randomUUID());
    setDone(null);
    setError({ text: firstTryArrived });
  }

  function handleSaved() {
    setId(crypto.randomUUID());
    setTyped((previous) => ({ ...previous, amount: "" }));
    setError(null);
    setDone("Saved");
  }

  async function send<Result>(change: () => Promise<Result | "loggedOut">) {
    setSending(true);
    onSendingChange(true);
    setRemoving(null);
    setDone(null);
    setError(null);
    const result = await change();
    onSendingChange(false);
    // The owner has left the month meanwhile.
    if (!statusRef.current) return "left";
    setSending(false);
    if (result === "loggedOut") onLoginEnded();
    else onSent();
    return result;
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const workerId = Number(typed.workerId);
    const { day } = typed;
    setDone(null);
    if (workerId === 0) {
      setError({ field: "employee", text: "Not saved. Choose the employee." });
      employeeRef.current?.focus();
      return;
    }
    // An earlier year is a typing mistake, such as 0026.
    if (day < "2000-01-01" || day > lastDay) {
      setError({
        field: "day",
        text: `Not saved. Choose a day in a closed month, up to ${formatDate(lastDay)}.`,
      });
      dayRef.current?.focus();
      return;
    }
    const removed = workers.find(({ id }) => id === workerId)?.lastDay;
    if (removed && day > removed) {
      setError({
        field: "day",
        text: `Not saved. They were removed, and their last day was ${formatDate(removed)}.`,
      });
      dayRef.current?.focus();
      return;
    }
    if (amountCents === null || amountCents === 0 || Math.abs(amountCents) > maxCents) {
      setError({
        field: "amount",
        text: "Not saved. Enter an amount like 25,10, and at most 100 000 €.",
      });
      amountRef.current?.focus();
      return;
    }
    const result = await send(() => saveCorrection({ id, workerId, day, amountCents }));
    if (result === "ok") handleSaved();
    else if (result === "alreadySaved") handleFirstTryArrived();
    else if (result === "gone") {
      setError({ text: "Not saved. They were removed, and that day is after their last one." });
    } else if (result === "failed") {
      setError({
        text: "Could not confirm that this is saved. Check your connection, then save again.",
      });
    } else if (typeof result === "object") setError({ text: `Not saved: ${result.refused}.` });
  }

  async function handleRemove(correction: Correction, what: string) {
    if (
      sending ||
      !confirm(`Remove the correction for ${what}, ${formatEuros(correction.amountCents)}?`)
    )
      return;
    const result = await send(() => removeCorrection(correction.id));
    if (result === "ok") {
      setDone("Removed");
      // The button that had the focus is gone.
      statusRef.current?.focus();
    } else if (result === "failed") {
      setRemoving(correction.id);
      setError({
        text: "Could not confirm that this is removed. Check your connection, then try again.",
      });
    } else if (typeof result === "object") setError({ text: `Not removed: ${result.refused}.` });
  }

  const describedBy = (field: Field) => ({
    "aria-invalid": error?.field === field,
    "aria-describedby": error?.field === field ? "correction-error" : undefined,
  });

  return (
    <section aria-labelledby="corrections" className={cardClass}>
      <div className="flex flex-col gap-1">
        <h2 id="corrections" className="text-lg font-medium">
          Corrections
        </h2>
        <p className="text-sm text-muted-foreground">
          Changes to the sales of closed months, paid in this month.
        </p>
      </div>
      {corrections.length > 0 && (
        <ul role="list" aria-label="Corrections" className="-my-3 divide-y">
          {corrections.map((correction) => {
            const name = names.get(correction.workerId) ?? "Unknown employee";
            const what = `${name}, ${formatDate(correction.day)}`;
            return (
              <li key={correction.id} className="flex min-h-14 flex-wrap items-center gap-3 py-1">
                <span className="grow basis-16 wrap-anywhere">{what}</span>{" "}
                <span className={cn("ml-auto shrink-0 font-medium tabular-nums", amountClass)}>
                  {formatEuros(correction.amountCents)}
                </span>
                {canChange && !kept.has(correction.workerId) && (
                  <Button
                    variant="ghost"
                    aria-label={`Remove the correction for ${what}, ${formatEuros(correction.amountCents)}`}
                    className="ml-auto size-11 shrink-0 rounded-xl text-muted-foreground"
                    onClick={() => void handleRemove(correction, what)}
                  >
                    <Trash2 aria-hidden="true" className="size-5" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canChange && (
        <Button
          variant="outline"
          aria-expanded={open}
          disabled={sending}
          focusableWhenDisabled
          className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50"
          onClick={() => {
            if (onToggle()) setTyped(nothingTyped);
          }}
        >
          {open ? "Close the form" : "Correct a closed month"}
        </Button>
      )}
      {open && (
        <form
          noValidate
          className="flex flex-col gap-4"
          onChange={() => setDone(null)}
          onSubmit={(event) => void handleSubmit(event)}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="correction-employee">Employee</Label>
            <select
              ref={employeeRef}
              id="correction-employee"
              value={typed.workerId}
              onChange={(event) => setTyped({ ...typed, workerId: event.target.value })}
              disabled={sending}
              className={cn(
                inputClass,
                "w-full border border-input text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/80 aria-invalid:border-destructive",
              )}
              {...describedBy("employee")}
            >
              <option value="">Choose…</option>
              {workers
                .filter(({ kind }) => kind === "employee")
                .map((worker) => (
                  <option key={worker.id} value={worker.id}>
                    {nameOf(worker)}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="correction-day">Day of the sales</Label>
            <Input
              ref={dayRef}
              id="correction-day"
              type="date"
              max={lastDay}
              value={typed.day}
              onChange={(event) => setTyped({ ...typed, day: event.target.value })}
              readOnly={sending}
              className={cn(inputClass, "min-w-0")}
              {...describedBy("day")}
            />
          </div>
          <fieldset disabled={sending} className="flex gap-1 rounded-2xl bg-secondary p-1">
            <legend className="sr-only">Add or take back sales</legend>
            {[
              { takesBack: false, label: "Add" },
              { takesBack: true, label: "Take back" },
            ].map(({ takesBack, label }) => (
              <label
                key={label}
                className="relative flex min-h-11 flex-1 items-center justify-center rounded-xl font-medium text-secondary-foreground has-checked:bg-card has-checked:shadow-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/80"
              >
                <input
                  type="radio"
                  name="direction"
                  checked={typed.takesBack === takesBack}
                  onChange={() => setTyped({ ...typed, takesBack })}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="correction-amount">Amount with VAT</Label>
            <div className="relative">
              <Input
                ref={amountRef}
                id="correction-amount"
                value={typed.amount}
                onChange={(event) => setTyped({ ...typed, amount: event.target.value })}
                readOnly={sending}
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="done"
                className={cn(inputClass, "pr-9 text-right tabular-nums")}
                {...describedBy("amount")}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
              >
                €
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Only the difference, not the whole day. The VAT rate and percentage of that day apply.
            </p>
          </div>
          {error && <ErrorMessage id="correction-error">{error.text}</ErrorMessage>}
          <Button
            type="submit"
            disabled={sending}
            focusableWhenDisabled
            className="h-auto min-h-12 w-full rounded-xl py-2 text-base whitespace-normal aria-disabled:opacity-50"
          >
            {sending ? "Sending…" : "Save correction"}
          </Button>
        </form>
      )}
      {!open && error && <ErrorMessage>{error.text}</ErrorMessage>}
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
  );
}
