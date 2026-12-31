import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchRecord, removeWorker, type Worker } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate, formatMonth, today } from "@/lib/day";
import { dotsId } from "@/lib/dots";
import { dialogClass, inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

// Asks before a worker is removed, and for their last day. Cancel has the focus, so that neither
// Enter nor Escape removes anyone.
export function RemoveDialog({
  worker: { id, name },
  onRemoved,
  onCancel,
  onSent,
  onLoginEnded,
}: {
  worker: Worker;
  onRemoved: (lastDay: string) => void;
  onCancel: () => void;
  // The server may have removed them, also when its answer got lost.
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  const [latest, setLatest] = useState<{ sale: string | null } | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [day, setDay] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const lastDay = today();

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      // While it is open, nothing else on the page can have the focus.
      dialog.close();
      document.getElementById(dotsId("worker", id))?.focus();
    };
    // The same worker as long as it is open.
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchRecord(id, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result === "loggedOut") onLoginEnded();
      else if (result === "failed") setLatest("failed");
      else {
        // Also a correction is something they sold. A total of nothing is what is left of a day
        // entered by mistake.
        const days = [...result.sales, ...result.corrections]
          .filter((sold) => sold.amountCents !== 0)
          .map((sold) => sold.day);
        const sale = days.toSorted().at(-1) ?? null;
        setLatest({ sale });
        setDay(sale ?? today());
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]);

  const soldLater = (sale: string) =>
    `They sold something on ${formatDate(sale)}, so their last day can’t be earlier.`;

  async function handleRemove() {
    if (sending || typeof latest !== "object") return;
    if (day < "2000-01-01" || day > lastDay) {
      setError("Not removed. Choose their last day, today at the latest.");
      return;
    }
    if (latest.sale !== null && day < latest.sale) {
      setError(soldLater(latest.sale));
      return;
    }
    setSending(true);
    setError(null);
    const result = await removeWorker(id, day);
    // The owner has left the screen meanwhile.
    if (!dialogRef.current) return;
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (result === "ok") onRemoved(day);
    else if (result === "failed") {
      setError(`Could not confirm that ${name} is removed. Check your connection, then try again.`);
    } else if ("invoicedMonth" in result) {
      setError(
        `Rent is invoiced for ${formatMonth(result.invoicedMonth)}, so their last day can’t be before that month. If that invoice is wrong, credit it first.`,
      );
    } else if ("latestSale" in result) {
      setLatest({ sale: result.latestSale });
      setError(soldLater(result.latestSale));
    } else onRemoved(result.removedWith);
    onSent();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="remove-title"
      aria-describedby="remove-text"
      // Escape. A removal that is on its way can't be taken back.
      onCancel={(event) => {
        event.preventDefault();
        if (!sending) onCancel();
      }}
      className={dialogClass}
    >
      <div className="flex flex-col gap-4">
        <h2 id="remove-title" className="text-lg font-semibold wrap-anywhere">
          Are you sure? {name} will be removed from the app.
        </h2>
        <p id="remove-text">
          Their sales and invoices are kept in the archive for at least 6 years. This cannot be
          undone in the app.
        </p>
        {latest === "loading" && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        {latest === "failed" && (
          <>
            <ErrorMessage>Their latest sale can’t be checked right now.</ErrorMessage>
            <Button
              variant="outline"
              className="h-12 w-full rounded-xl border-input bg-card text-base"
              onClick={() => {
                setLatest("loading");
                setAttempt((previous) => previous + 1);
              }}
            >
              Try again
            </Button>
          </>
        )}
        {typeof latest === "object" && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="last-day">Last day at the salon</Label>
            <Input
              id="last-day"
              type="date"
              value={day}
              min={latest.sale ?? undefined}
              max={lastDay}
              readOnly={sending}
              aria-describedby={error ? "remove-error" : undefined}
              className={cn(inputClass, "min-w-0")}
              onChange={(event) => {
                setDay(event.target.value);
                setError(null);
              }}
            />
          </div>
        )}
        {error && <ErrorMessage id="remove-error">{error}</ErrorMessage>}
        <div className="flex flex-col gap-3">
          <Button
            ref={cancelRef}
            disabled={sending}
            focusableWhenDisabled
            className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={sending || typeof latest !== "object"}
            focusableWhenDisabled
            className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
            onClick={() => void handleRemove()}
          >
            {sending ? "Removing…" : "Remove"}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
