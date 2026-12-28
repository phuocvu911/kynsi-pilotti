import { Trash2 } from "lucide-react";
import { useId, useRef, useState, type SubmitEvent } from "react";
import { removeSplit, saveSplit, type Split } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate, today } from "@/lib/day";
import { formatPercentage, inputToBasisPoints } from "@/lib/percent";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const errorMessages = {
  percentage: "Not saved. Enter a percentage from 0 to 100, like 50 or 55,5.",
  from: "Not saved. Choose the day it starts.",
  saving: "Could not confirm that this is saved. Check your connection, then save again.",
  removing: "Could not confirm that this is removed. Check your connection, then try again.",
};

// The percentage that applies today, and a form that opens below it to change it.
export function EmployeeSplit({
  workerId,
  name,
  splits,
  onChanged,
  onLoginEnded,
}: {
  workerId: number;
  name: string;
  // Ordered by the day they start.
  splits: Split[];
  onChanged: () => void;
  onLoginEnded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  const current = splits.findLast(({ from }) => from <= today());
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 pl-[1.875rem]">
        <span className="text-muted-foreground">
          {current
            ? `${formatPercentage(current.basisPoints)} since ${formatDate(current.from)}`
            : "No percentage yet"}
        </span>
        <Button
          variant="outline"
          aria-expanded={open}
          aria-controls={open ? formId : undefined}
          className="h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base"
          onClick={() => setOpen(!open)}
        >
          {open ? "Close" : splits.length > 0 ? "Change" : "Set"}
          <span className="sr-only"> percentage for {name}</span>
        </Button>
      </div>
      {open && (
        <SplitForm
          id={formId}
          workerId={workerId}
          splits={splits}
          onChanged={onChanged}
          onLoginEnded={onLoginEnded}
        />
      )}
    </div>
  );
}

function SplitForm({
  id,
  workerId,
  splits,
  onChanged,
  onLoginEnded,
}: {
  id: string;
  workerId: number;
  splits: Split[];
  onChanged: () => void;
  onLoginEnded: () => void;
}) {
  const [state, setState] = useState<"idle" | "sending" | "saved" | "removed">("idle");
  const [error, setError] = useState<keyof typeof errorMessages | null>(null);
  const percentageRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const sending = state === "sending";

  async function send(
    change: () => Promise<"ok" | "loggedOut" | "failed">,
    done: "saved" | "removed",
  ) {
    setState("sending");
    setError(null);
    const result = await change();
    // The owner has closed the form or left the screen meanwhile.
    if (!percentageRef.current) {
      if (result === "ok") onChanged();
      return;
    }
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    setState(result === "ok" ? done : "idle");
    if (result === "ok") onChanged();
    else setError(done === "saved" ? "saving" : "removing");
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    const basisPoints = inputToBasisPoints(fields.get("percentage") as string);
    const from = fields.get("from") as string;
    setState("idle");
    if (basisPoints === null) {
      setError("percentage");
      percentageRef.current?.focus();
    } else if (from === "") {
      setError("from");
      fromRef.current?.focus();
    } else {
      void send(() => saveSplit({ workerId, from, basisPoints }), "saved");
    }
  }

  function handleRemove(split: Split) {
    if (sending) return;
    const what = `${formatPercentage(split.basisPoints)} from ${formatDate(split.from)}`;
    if (!confirm(`Remove ${what}? Shares since then will use the percentage before it.`)) return;
    void send(() => removeSplit(split), "removed");
  }

  return (
    <form
      id={id}
      noValidate
      className="flex flex-col gap-4 pb-2"
      onChange={() => setState("idle")}
      onSubmit={handleSubmit}
    >
      <div className="flex gap-3">
        <div className="flex w-28 shrink-0 flex-col gap-2">
          <Label htmlFor={`${id}-percentage`}>Percentage</Label>
          <div className="relative">
            <Input
              ref={percentageRef}
              id={`${id}-percentage`}
              name="percentage"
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
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Label htmlFor={`${id}-from`}>From</Label>
          <Input
            ref={fromRef}
            id={`${id}-from`}
            name="from"
            type="date"
            readOnly={sending}
            // The first day of this month, because shares are paid by the month.
            defaultValue={`${today().slice(0, 7)}-01`}
            aria-invalid={error === "from"}
            aria-describedby={error ? `${id}-error` : undefined}
            className={cn(inputClass, "min-w-0")}
          />
        </div>
      </div>
      {error && <ErrorMessage id={`${id}-error`}>{errorMessages[error]}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        Save
      </Button>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="text-center font-medium empty:-mt-4">
        {state === "saved" && "Saved"}
        {state === "removed" && "Removed"}
      </p>
      {splits.length > 0 && (
        <ul role="list" aria-label="Percentages" className="divide-y border-t">
          {splits.toReversed().map((split) => {
            const what = `${formatPercentage(split.basisPoints)} from ${formatDate(split.from)}`;
            return (
              <li key={split.from} className="flex items-center justify-between gap-3 py-1">
                <span className="tabular-nums">{what}</span>
                <Button
                  variant="ghost"
                  aria-label={`Remove ${what}`}
                  className="size-11 shrink-0 rounded-xl text-muted-foreground"
                  onClick={() => handleRemove(split)}
                >
                  <Trash2 aria-hidden="true" className="size-5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </form>
  );
}
