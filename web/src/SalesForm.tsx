import { Lock } from "lucide-react";
import { useEffect, useState, type SubmitEvent } from "react";
import { saveSales, type Worker } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDay, formatMonth } from "@/lib/day";
import { centsToInput, formatEuros, inputToCents } from "@/lib/money";
import { nameOf } from "@/lib/name";
import { inputClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const errorMessages = {
  empty: "Not saved. Write 0 if there were no sales.",
  unreadable: "Not saved. Write it like 1310,50.",
  invalid: "Not saved. One day can’t be more than 100 000 €.",
  closed: "Not saved. This month is closed.",
  gone: "Not saved. They were removed, and this day is after their last one.",
  failed: "Could not confirm that this is saved. Check your connection, then save again.",
};
type RowError = keyof typeof errorMessages;

// One day's totals. What the owner types stays here until the server has it.
export function SalesForm({
  day,
  employees,
  initialTotals,
  closed,
  onUnsavedChange,
  onLoginEnded,
}: {
  day: string;
  employees: Worker[];
  initialTotals: ReadonlyMap<number, number>;
  // Its month is closed, so nothing can be changed.
  closed: boolean;
  onUnsavedChange: (unsaved: boolean) => void;
  onLoginEnded: () => void;
}) {
  // All by employee id.
  const [totals, setTotals] = useState(initialTotals);
  const [typed, setTyped] = useState<ReadonlyMap<number, string>>(new Map());
  // Employees whose last save got no answer, so the server may have the old amount or the new one.
  const [unconfirmed, setUnconfirmed] = useState<ReadonlySet<number>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<number, RowError>>(new Map());
  const [state, setState] = useState<"idle" | "saving" | "saved" | "loginEnded">("idle");

  const rows = employees.map((employee) => {
    const saved = totals.get(employee.id);
    const text = typed.get(employee.id) ?? (saved === undefined ? "" : centsToInput(saved));
    const isEmpty = text.trim() === "";
    const cents = inputToCents(text);
    const changed =
      unconfirmed.has(employee.id) || (isEmpty ? saved !== undefined : cents !== saved);
    return {
      employee,
      text,
      isEmpty,
      cents,
      changed,
    };
  });
  const changedRows = rows.filter(({ changed }) => changed);
  const unsaved = changedRows.length > 0;
  const canAdd = rows.every(({ isEmpty, cents }) => isEmpty || cents !== null);

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  function handleType(id: number, text: string) {
    setTyped(new Map(typed).set(id, text));
    setErrors(new Map([...errors].filter(([errorId]) => errorId !== id)));
    setState("idle");
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving" || !unsaved) return;
    setState("saving");
    setErrors(new Map());

    const results = await Promise.all(
      changedRows.map(async ({ employee: { id }, isEmpty, cents }) => {
        if (cents === null) return { id, cents, result: isEmpty ? "empty" : "unreadable" } as const;
        return { id, cents, result: await saveSales(day, { workerId: id, amountCents: cents }) };
      }),
    );

    const nextTotals = new Map(totals);
    const nextTyped = new Map(typed);
    const nextUnconfirmed = new Set(unconfirmed);
    const nextErrors = new Map<number, RowError>();
    let loginEnded = false;
    for (const { id, cents, result } of results) {
      if (result === "loggedOut") loginEnded = true;
      else if (result !== "ok") {
        nextErrors.set(id, result);
        if (result === "failed") nextUnconfirmed.add(id);
      } else {
        nextTotals.set(id, cents);
        nextTyped.delete(id);
        nextUnconfirmed.delete(id);
      }
    }
    setTotals(nextTotals);
    setTyped(nextTyped);
    setUnconfirmed(nextUnconfirmed);
    setErrors(nextErrors);
    if (loginEnded) setState("loginEnded");
    else setState(nextErrors.size > 0 ? "idle" : "saved");
  }

  const saving = state === "saving";
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(event) => void handleSubmit(event)}>
      <p className="-mt-3 text-sm text-muted-foreground">What each employee sold, with VAT.</p>
      <ul role="list" className="flex flex-col gap-4">
        {rows.map(({ employee, text }) => {
          const { id } = employee;
          const error = errors.get(id);
          return (
            <li key={id} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <Label
                  htmlFor={`sales-${id}`}
                  className="block grow basis-16 text-lg font-medium wrap-anywhere"
                >
                  {nameOf(employee)}
                </Label>
                <div className="relative ml-auto w-36 max-w-full shrink-0">
                  <Input
                    id={`sales-${id}`}
                    value={text}
                    readOnly={saving || closed}
                    inputMode="decimal"
                    autoComplete="off"
                    enterKeyHint="done"
                    aria-invalid={error !== undefined && error !== "failed" && error !== "closed"}
                    aria-describedby={error && `sales-${id}-error`}
                    className={cn(inputClass, "pr-9 text-right text-lg tabular-nums md:text-lg")}
                    onChange={(event) => handleType(id, event.target.value)}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
                  >
                    €
                  </span>
                </div>
              </div>
              {error && (
                <ErrorMessage id={`sales-${id}-error`}>{errorMessages[error]}</ErrorMessage>
              )}
            </li>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
        <span className="font-medium">Day total</span>
        <span className={totalClass}>
          {canAdd ? formatEuros(rows.reduce((sum, { cents }) => sum + (cents ?? 0), 0)) : "–"}
        </span>
      </p>
      {state === "loginEnded" ? (
        <>
          <ErrorMessage>
            Not everything for {formatDay(day)} was saved, because your login has ended. Write the
            amounts down, then log in again.
          </ErrorMessage>
          <Button type="button" className="h-12 w-full rounded-xl text-base" onClick={onLoginEnded}>
            Log in again
          </Button>
        </>
      ) : closed ? (
        <div>
          <p className="flex items-center gap-2 font-medium">
            <Lock aria-hidden="true" className="size-5 shrink-0" />
            {formatMonth(day.slice(0, 7))} is closed
          </p>
          <a
            href="#split"
            className="flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
          >
            Correct it on the split screen
          </a>
        </div>
      ) : (
        <Button
          type="submit"
          disabled={saving || !unsaved}
          focusableWhenDisabled
          className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      )}
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="text-center font-medium empty:-mt-5">
        {state === "saved" && "Saved"}
      </p>
    </form>
  );
}
