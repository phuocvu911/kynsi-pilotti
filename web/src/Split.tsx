import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchShares, fetchWorkers, type Share, type Worker } from "@/api";
import { Button } from "@/components/ui/button";
import { addMonths, formatDate, formatMonth, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { ScreenHeading } from "@/ScreenHeading";

// What the split gives each employee for a month.
export function Split({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [loaded, setLoaded] = useState<
    { shares: Share[]; workers: Worker[] } | "loading" | "failed"
  >("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([fetchShares(month, signal), fetchWorkers(signal)]).then(
      ([shares, workers]) => {
        if (signal.aborted) return;
        if (shares === "loggedOut" || workers === "loggedOut") onLoginEnded();
        else if (shares === "failed" || workers === "failed") setLoaded("failed");
        else setLoaded({ shares, workers });
      },
    );
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, attempt]);

  function handleMonth(next: string) {
    setMonth(next);
    setLoaded("loading");
  }

  const arrowClass = "size-12 shrink-0 rounded-xl border-input bg-card";
  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Split</ScreenHeading>
      <section aria-labelledby="split-month" className={cardClass}>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            aria-label="Previous month"
            className={arrowClass}
            onClick={() => handleMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </Button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id="split-month" aria-live="polite" className="text-lg font-medium">
              {formatMonth(month)}
            </h2>
            {month === thisMonth && (
              <p className="text-sm text-muted-foreground">So far this month</p>
            )}
          </div>
          <Button
            variant="outline"
            aria-label="Next month"
            disabled={month >= thisMonth}
            focusableWhenDisabled
            className={cn(arrowClass, "aria-disabled:opacity-50")}
            onClick={() => handleMonth(addMonths(month, 1))}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </Button>
        </div>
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
                setAttempt((previous) => previous + 1);
              }}
            >
              Try again
            </Button>
          </>
        )}
        {typeof loaded === "object" &&
          (loaded.shares.length === 0 ? (
            <p className="font-medium">No sales in this month</p>
          ) : (
            <ShareList {...loaded} />
          ))}
      </section>
    </>
  );
}

const unknown = (
  <>
    <span aria-hidden="true">–</span>
    <span className="sr-only">not known yet</span>
  </>
);

function ShareList({ shares, workers }: { shares: Share[]; workers: Worker[] }) {
  const names = new Map(workers.map(({ id, name }) => [id, name]));
  const rows = shares
    .map((share) => ({ ...share, name: names.get(share.workerId) ?? "Unknown employee" }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "fi"));
  const withoutSales = workers.filter(
    ({ id, kind }) => kind === "employee" && !shares.some(({ workerId }) => workerId === id),
  );
  // Each share is an amount to pay, so the total adds the rounded amounts.
  const total = shares.reduce<number | null>(
    (sum, { shareCents }) => (sum === null || shareCents === null ? null : sum + shareCents),
    0,
  );
  return (
    <>
      <ul role="list" className="-my-3 divide-y">
        {rows.map(({ workerId, name, salesCents, salesWithoutVatCents, shareCents, missing }) => (
          <li key={workerId} className="flex flex-col gap-1 py-3">
            <p className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-lg font-medium wrap-anywhere">{name}</span>{" "}
              <span className="shrink-0 text-xl font-semibold tabular-nums">
                {shareCents === null ? unknown : formatEuros(shareCents)}
              </span>
            </p>
            <p className="flex justify-between gap-3 text-sm text-muted-foreground tabular-nums">
              <span>Sales with VAT</span> <span>{formatEuros(salesCents)}</span>
            </p>
            {salesWithoutVatCents !== null && (
              <p className="flex justify-between gap-3 text-sm text-muted-foreground tabular-nums">
                <span>Sales without VAT</span> <span>{formatEuros(salesWithoutVatCents)}</span>
              </p>
            )}
            {missing?.what === "percentage" && (
              <>
                <p className="font-medium">No percentage on {formatDate(missing.day)}</p>
                <a
                  href="#workers"
                  className="flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
                >
                  Set a percentage
                </a>
              </>
            )}
            {missing?.what === "vatRate" && (
              <p className="font-medium">No VAT rate on {formatDate(missing.day)}</p>
            )}
          </li>
        ))}
      </ul>
      {withoutSales.length > 0 && (
        <p className="border-t pt-4 text-muted-foreground wrap-anywhere">
          No sales entered for {withoutSales.map(({ name }) => name).join(", ")}
        </p>
      )}
      <p className="flex items-baseline justify-between gap-3 border-t pt-4">
        <span className="font-medium">Total shares</span>{" "}
        <span className="text-2xl font-semibold tabular-nums">
          {total === null ? unknown : formatEuros(total)}
        </span>
      </p>
    </>
  );
}
