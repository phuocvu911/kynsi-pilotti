import { Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  closeMonth,
  fetchClosedThrough,
  fetchCorrections,
  fetchShares,
  fetchSplits,
  fetchWorkers,
  saveSplit,
  type Correction,
  type Share,
  type Split as Percentages,
  type Worker,
} from "@/api";
import { Corrections } from "@/Corrections";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { addMonths, formatDate, formatMonth, isClosed, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { nameOf } from "@/lib/name";
import { amountClass, cardClass, columnsClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { PercentageSetting } from "@/PercentageSetting";
import { OutdatedWarning } from "@/OutdatedWarning";
import { ScreenHeading } from "@/ScreenHeading";
import { monthInAddress } from "@/useMonth";

interface Loaded {
  shares: Share[];
  workers: Worker[];
  corrections: Correction[];
  splits: Percentages[];
  // The newest closed month.
  closedThrough: string | null;
}

// What the split gives each employee for a month.
export function Split({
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
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(() => monthInAddress() ?? thisMonth);
  const [loaded, setLoaded] = useState<Loaded | "loading" | "failed">("loading");
  // What is on screen could not be loaded again after a change.
  const [outdated, setOutdated] = useState(false);
  // A removed employee's percentage is open in its window.
  const [windowOpen, setWindowOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [sendingCorrection, setSendingCorrection] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The forms here that hold something unsaved: the correction and removed employees' percentages.
  const unsaved = useRef(new Set<string>());
  const report = (form: string, isUnsaved: boolean) => {
    if (isUnsaved) unsaved.current.add(form);
    else unsaved.current.delete(form);
    onUnsavedChange(unsaved.current.size > 0);
  };
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      fetchShares(month, signal),
      fetchWorkers(signal),
      fetchCorrections(month, signal),
      fetchClosedThrough(signal),
      fetchSplits(signal),
    ]).then(([shares, workers, corrections, closedThrough, splits]) => {
      if (signal.aborted) return;
      if (
        shares === "loggedOut" ||
        workers === "loggedOut" ||
        corrections === "loggedOut" ||
        closedThrough === "loggedOut" ||
        splits === "loggedOut"
      ) {
        onLoginEnded();
      } else if (
        shares === "failed" ||
        workers === "failed" ||
        corrections === "failed" ||
        closedThrough === "failed" ||
        splits === "failed"
      ) {
        // Keeps a month that is already shown, because its form may hold something unsaved.
        setLoaded((previous) => (previous === "loading" ? "failed" : previous));
        setOutdated(true);
      } else {
        setLoaded({ shares, workers, corrections, splits, closedThrough: closedThrough.month });
        setOutdated(false);
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, attempt]);

  const load = () => setAttempt((previous) => previous + 1);
  const warning = outdated && <OutdatedWarning onRetry={load} />;

  function handleMonth(next: string) {
    if (!confirmLeaving()) return;
    setCorrecting(false);
    setMonth(next);
    setLoaded("loading");
  }

  const closedThrough = typeof loaded === "object" ? loaded.closedThrough : null;
  const closed = isClosed(month, closedThrough);
  // Corrections are paid in the first open month.
  const correctionMonth = closedThrough && addMonths(closedThrough, 1);
  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Split</ScreenHeading>
      <div className={columnsClass}>
        <section aria-labelledby="split-month" className={cardClass}>
          <MonthPicker
            id="split-month"
            month={month}
            lastMonth={thisMonth}
            // Coming back before it arrives, the owner could enter it a second time.
            disabled={sendingCorrection}
            headingRef={headingRef}
            onChange={handleMonth}
          >
            {closed && (
              <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
                <Lock aria-hidden="true" className="size-4" />
                Closed
              </p>
            )}
            {month === thisMonth && (
              <p className="text-sm text-muted-foreground">So far this month</p>
            )}
          </MonthPicker>
          {loaded === "loading" && (
            <p role="status" className="text-muted-foreground">
              Loading…
            </p>
          )}
          {loaded === "failed" && (
            <>
              <p role="alert">
                The split can’t be shown right now. Check your connection, or try again in a moment.
              </p>
              <Button
                className="h-12 w-full rounded-xl text-base"
                onClick={() => {
                  setLoaded("loading");
                  load();
                }}
              >
                Try again
              </Button>
            </>
          )}
          {/* The window covers this, so it says it there instead. */}
          {typeof loaded === "object" && !windowOpen && warning}
          {typeof loaded === "object" &&
            (loaded.shares.length === 0 ? (
              <p className="font-medium">No sales in this month</p>
            ) : (
              <>
                <ShareList
                  month={month}
                  closedThrough={closedThrough}
                  shares={loaded.shares}
                  workers={loaded.workers}
                  splits={loaded.splits}
                  confirmLeaving={confirmLeaving}
                  isUnsaved={(form) => unsaved.current.has(form)}
                  onUnsavedChange={report}
                  warning={warning}
                  onWindowChange={setWindowOpen}
                  onSent={load}
                  onLoginEnded={onLoginEnded}
                />
                {!closed && !correcting && month < thisMonth && (
                  <CloseMonth
                    key={month}
                    month={month}
                    shares={loaded.shares}
                    workers={loaded.workers}
                    confirmLeaving={confirmLeaving}
                    onClosed={() => headingRef.current?.focus()}
                    onSent={load}
                    onLoginEnded={onLoginEnded}
                  />
                )}
              </>
            ))}
          {correctionMonth && month !== correctionMonth && (
            <Button
              variant="outline"
              className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal"
              onClick={() => handleMonth(correctionMonth)}
            >
              Corrections go in {formatMonth(correctionMonth)}
            </Button>
          )}
        </section>
        {typeof loaded === "object" &&
          closedThrough &&
          (month === correctionMonth || loaded.corrections.length > 0) && (
            <div>
              <Corrections
                key={month}
                corrections={loaded.corrections}
                workers={loaded.workers}
                closedThrough={closedThrough}
                canChange={month === correctionMonth}
                open={correcting && month === correctionMonth}
                onToggle={() => {
                  if (!confirmLeaving()) return false;
                  setCorrecting((previous) => !previous);
                  return true;
                }}
                onSendingChange={setSendingCorrection}
                onUnsavedChange={(isUnsaved) => report("correction", isUnsaved)}
                onSent={load}
                onLoginEnded={onLoginEnded}
              />
            </div>
          )}
      </div>
    </>
  );
}

export function Unknown() {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">not known yet</span>
    </>
  );
}

function ShareList({
  month,
  closedThrough,
  shares,
  workers,
  ...percentageProps
}: {
  month: string;
  closedThrough: string | null;
  shares: Share[];
  workers: Worker[];
} & Omit<
  React.ComponentProps<typeof RemovedPercentage>,
  "worker" | "from" | "month" | "closedThrough"
>) {
  const byId = new Map(workers.map((worker) => [worker.id, worker]));
  const rows = shares
    .map((share) => {
      const worker = byId.get(share.workerId);
      return { ...share, worker, name: worker ? nameOf(worker) : "Unknown employee" };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name, "fi"));
  const withoutSales = employeesWithoutSales(shares, workers);
  const total = totalShares(shares);
  return (
    <>
      <ul role="list" aria-label="Shares" className="-my-3 divide-y">
        {rows.map(
          ({
            workerId,
            name,
            worker,
            salesCents,
            correctionCents,
            salesWithoutVatCents,
            shareCents,
            missing,
          }) => (
            <li key={workerId} className="flex flex-col gap-1 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="grow basis-16 text-lg font-medium wrap-anywhere">{name}</span>{" "}
                <span className="ml-auto shrink-0 text-[length:min(1.25rem,6.5vw)]/[calc(1.75/1.25)] font-semibold whitespace-nowrap tabular-nums">
                  {shareCents === null ? <Unknown /> : formatEuros(shareCents)}
                </span>
              </p>
              <p className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
                <span>Sales with VAT</span>{" "}
                <span className={cn("ml-auto", amountClass)}>{formatEuros(salesCents)}</span>
              </p>
              {correctionCents !== 0 && (
                <p className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
                  <span>Corrections with VAT</span>{" "}
                  <span className={cn("ml-auto", amountClass)}>{formatEuros(correctionCents)}</span>
                </p>
              )}
              {salesWithoutVatCents !== null && (
                <p className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
                  <span>{correctionCents === 0 ? "Sales" : "Together"} without VAT</span>{" "}
                  <span className={cn("ml-auto", amountClass)}>
                    {formatEuros(salesWithoutVatCents)}
                  </span>
                </p>
              )}
              {shareCents !== null && shareCents < 0 && (
                <p className="text-sm font-medium">
                  Less than zero isn’t carried over to the next month. Settle it with {name}.
                </p>
              )}
              {missing?.what === "percentage" && (
                <>
                  <p className="font-medium">No percentage on {formatDate(missing.day)}</p>
                  {!worker?.lastDay && (
                    <a
                      href={`#workers/${month}`}
                      className="flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
                    >
                      Set a percentage
                    </a>
                  )}
                </>
              )}
              {missing?.what === "vatRate" && (
                <p className="font-medium">No VAT rate on {formatDate(missing.day)}</p>
              )}
              {/* The workers screen does not list a removed employee, so theirs is set here. */}
              {worker?.lastDay &&
                !isClosed(month, closedThrough) &&
                (salesCents !== 0 || missing?.what === "percentage") && (
                  <RemovedPercentage
                    worker={worker}
                    month={month}
                    closedThrough={closedThrough}
                    from={percentageStart(
                      month,
                      closedThrough,
                      worker.lastDay,
                      missing,
                      percentageProps.splits.filter(({ workerId: id }) => id === worker.id),
                    )}
                    {...percentageProps}
                  />
                )}
            </li>
          ),
        )}
      </ul>
      {withoutSales && (
        <p className="border-t pt-4 text-muted-foreground wrap-anywhere">{withoutSales}</p>
      )}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-4">
        <span className="font-medium">Total shares</span>{" "}
        <span className={totalClass}>{total === null ? <Unknown /> : formatEuros(total)}</span>
      </p>
    </>
  );
}

// A removed employee is not on the workers screen, so their missing percentage is set here.
// The day a removed employee's form starts with. That of the percentage they have, so that saving
// replaces it, unless days are missing one or its month is closed.
function percentageStart(
  month: string,
  closedThrough: string | null,
  lastDay: string,
  missing: Share["missing"],
  own: Percentages[],
): string {
  if (missing?.what === "percentage") return `${missing.day.slice(0, 7)}-01`;
  // One from after their last day counts for nothing they sold.
  const current = own.findLast(({ from }) => from.slice(0, 7) <= month && from <= lastDay);
  return current && !isClosed(current.from.slice(0, 7), closedThrough)
    ? current.from
    : `${month}-01`;
}

function RemovedPercentage({
  worker: { id, name },
  from,
  month,
  closedThrough,
  splits,
  confirmLeaving,
  isUnsaved,
  onUnsavedChange,
  warning,
  onWindowChange,
  onSent,
  onLoginEnded,
}: {
  worker: Worker;
  // The day the form starts with.
  from: string;
  month: string;
  closedThrough: string | null;
  splits: Percentages[];
  confirmLeaving: () => boolean;
  isUnsaved: (form: string) => boolean;
  // Each form reports for itself, or saving one would drop the warning for another.
  onUnsavedChange: (form: string, unsaved: boolean) => void;
  warning: React.ReactNode;
  onWindowChange: (open: boolean) => void;
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // Also when the row goes away with its window open.
  useEffect(() => {
    if (!open) return;
    onWindowChange(true);
    return () => onWindowChange(false);
  }, [open, onWindowChange]);
  const form = `percentage-${id}`;
  // Opening or closing keeps what is typed elsewhere, so it asks only about this percentage.
  const toggle = () => {
    if (!isUnsaved(form) || confirmLeaving()) setOpen(!open);
  };
  return (
    <PercentageSetting
      of={{ employee: name }}
      list={splits.filter(({ workerId }) => workerId === id)}
      defaultFrom={from}
      shown={{ month, closedThrough }}
      warning={warning}
      onSave={(percentage) => saveSplit({ workerId: id, ...percentage })}
      open={open}
      sending={sending}
      onToggle={toggle}
      onClose={toggle}
      onSendingChange={setSending}
      onUnsavedChange={(unsaved) => onUnsavedChange(form, unsaved)}
      onSent={onSent}
      onLoginEnded={onLoginEnded}
    />
  );
}

// Each share is an amount to pay, so the total adds the rounded amounts. It is null while one is missing.
function totalShares(shares: Share[]): number | null {
  return shares.reduce<number | null>(
    (sum, { shareCents }) => (sum === null || shareCents === null ? null : sum + shareCents),
    0,
  );
}

function employeesWithoutSales(shares: Share[], workers: Worker[]): string | null {
  // A share can also come from corrections alone.
  const withSales = new Set(
    shares
      .filter(({ salesCents, correctionCents }) => salesCents !== 0 || correctionCents === 0)
      .map(({ workerId }) => workerId),
  );
  const names = workers
    .filter(({ id, kind, lastDay }) => kind === "employee" && !lastDay && !withSales.has(id))
    .map(({ name }) => name);
  return names.length === 0 ? null : `No sales entered for ${names.join(", ")}`;
}

function CloseMonth({
  month,
  shares,
  workers,
  confirmLeaving,
  onClosed,
  onSent,
  onLoginEnded,
}: {
  month: string;
  shares: Share[];
  workers: Worker[];
  // Closing takes away the forms, so it asks about what is typed in one.
  confirmLeaving: () => boolean;
  onClosed: () => void;
  // The month may be closed, also when the answer got lost.
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = totalShares(shares);
  if (total === null) return null;
  const name = formatMonth(month);

  async function handleClick() {
    if (sending || total === null || !confirmLeaving()) return;
    const withoutSales = employeesWithoutSales(shares, workers);
    const question = [
      `Close ${name} with ${formatEuros(total)} in shares?`,
      ...(withoutSales ? [`${withoutSales}.`] : []),
      "Every month before it closes too. You can’t change the sales or percentages of a closed month, or open it again.",
    ].join("\n\n");
    if (!confirm(question)) return;
    setSending(true);
    setError(null);
    const result = await closeMonth(month, shares);
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (typeof result === "object") setError(`Close ${formatMonth(result.closeFirst)} first.`);
    if (result === "ok") onClosed();
    if (result === "refused") setError("Not closed. Check the shares, then try again.");
    if (result === "failed") {
      setError(
        "Could not confirm that the month is closed. Check your connection, then try again.",
      );
    }
    onSent();
  }

  return (
    <>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <Button
        disabled={sending}
        focusableWhenDisabled
        className="h-auto min-h-12 w-full rounded-xl py-2 text-base whitespace-normal aria-disabled:opacity-50"
        onClick={() => void handleClick()}
      >
        {sending ? "Closing…" : `Close ${name}`}
      </Button>
      <p className="-mt-2 text-sm text-muted-foreground">
        Close it once everyone is paid. Its sales and percentages can’t be changed after that.
      </p>
    </>
  );
}
