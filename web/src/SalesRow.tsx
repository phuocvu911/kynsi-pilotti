import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { saveSales, type Worker } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDay } from "@/lib/day";
import { centsToInput, formatEuros, inputToCents } from "@/lib/money";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const errorMessages = {
  empty: "Not saved. Write 0 if there were no sales.",
  unreadable: "Not saved. Write it like 1310,50.",
  invalid: "Not saved. One day can’t be more than 100 000 €.",
  failed: "Not saved. Check your connection.",
};

// One employee's total for a day. It is saved when the owner leaves the field.
export function SalesRow({
  day,
  employee,
  savedCents,
  onSaved,
  onLateFailure,
  onLoginEnded,
}: {
  day: string;
  employee: Worker;
  savedCents: number | undefined;
  onSaved: (cents: number) => void;
  // Reports a failed save when this row is no longer there to show it.
  onLateFailure: (message: string) => void;
  onLoginEnded: () => void;
}) {
  const [text, setText] = useState(savedCents === undefined ? "" : centsToInput(savedCents));
  const [state, setState] = useState<"idle" | "saving" | "saved" | keyof typeof errorMessages>(
    "idle",
  );
  // What the server confirmed last, and what it has once every save sent so far has arrived.
  // The second is undefined when unknown, so that the same amount can be sent again.
  const confirmedCents = useRef(savedCents);
  const sentCents = useRef(savedCents);
  const lastSave = useRef<Promise<void>>(Promise.resolve());
  const saves = useRef(0);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const id = `sales-${employee.id}`;

  function handleBlur() {
    const cents = inputToCents(text);
    if (text.trim() === "") {
      if (confirmedCents.current !== undefined) setState("empty");
    } else if (cents === null) setState("unreadable");
    else if (cents !== sentCents.current) save(cents);
  }

  function save(cents: number) {
    const number = ++saves.current;
    sentCents.current = cents;
    setState("saving");
    // One at a time, or a slow save could overwrite a later correction.
    lastSave.current = lastSave.current.then(async () => {
      const result = await saveSales(day, { workerId: employee.id, amountCents: cents });
      if (result === "loggedOut") {
        onLoginEnded();
        return;
      }
      if (closed.current && result !== "ok") {
        onLateFailure(`Not saved: ${employee.name}, ${formatDay(day)}, ${formatEuros(cents)}.`);
        return;
      }
      if (result === "ok") {
        confirmedCents.current = cents;
        onSaved(cents);
      }
      if (number !== saves.current) return;
      if (result === "invalid") sentCents.current = confirmedCents.current;
      if (result === "failed") sentCents.current = undefined;
      // Leaves the message alone if the owner is already typing something else.
      setState((previous) =>
        previous === "saving" ? (result === "ok" ? "saved" : result) : previous,
      );
    });
  }

  const error = state in errorMessages ? (state as keyof typeof errorMessages) : null;
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <Label htmlFor={id} className="block text-lg font-medium wrap-anywhere">
            {employee.name}
          </Label>
          <span role="status" className="text-sm text-muted-foreground">
            {state === "saving" && "Saving…"}
            {state === "saved" && (
              <span className="flex items-center gap-1">
                <Check aria-hidden="true" className="size-4" />
                Saved
              </span>
            )}
          </span>
        </div>
        <div className="relative w-36 shrink-0">
          <Input
            id={id}
            value={text}
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            aria-invalid={error !== null && error !== "failed"}
            aria-describedby={error ? `${id}-error` : undefined}
            className={cn(inputClass, "pr-9 text-right text-lg tabular-nums md:text-lg")}
            onChange={(event) => {
              setText(event.target.value);
              setState("idle");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={handleBlur}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
          >
            €
          </span>
        </div>
      </div>
      {error && <ErrorMessage id={`${id}-error`}>{errorMessages[error]}</ErrorMessage>}
      {error === "failed" && (
        <Button
          variant="outline"
          className="h-12 w-full rounded-xl border-input bg-card text-base"
          onClick={handleBlur}
        >
          Save again
        </Button>
      )}
    </li>
  );
}
