import { useEffect, useState } from "react";
import { fetchClosedThrough, fetchSales, fetchWorkers, type Worker } from "@/api";
import { Button } from "@/components/ui/button";
import { DayPicker } from "@/DayPicker";
import { isClosed, today } from "@/lib/day";
import { cardClass } from "@/lib/styles";
import { SalesForm } from "@/SalesForm";
import { ScreenHeading } from "@/ScreenHeading";

interface DaySales {
  employees: Worker[];
  // Saved cents by employee id.
  totals: Map<number, number>;
  closed: boolean;
}

export function Sales({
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
  const [day, setDay] = useState(today);
  const [sales, setSales] = useState<DaySales | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      fetchWorkers(signal),
      fetchSales(day, signal),
      fetchClosedThrough(signal),
    ]).then(([workers, totals, closedThrough]) => {
      if (signal.aborted) return;
      if (workers === "loggedOut" || totals === "loggedOut" || closedThrough === "loggedOut") {
        onLoginEnded();
      } else if (workers === "failed" || totals === "failed" || closedThrough === "failed") {
        setSales("failed");
      } else {
        setSales({
          // A removed one is there up to their last day.
          employees: workers.filter(
            ({ kind, lastDay }) => kind === "employee" && (!lastDay || day <= lastDay),
          ),
          totals: new Map(totals.map(({ workerId, amountCents }) => [workerId, amountCents])),
          closed: isClosed(day.slice(0, 7), closedThrough.month),
        });
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, attempt]);

  function handleDay(next: string) {
    if (!confirmLeaving()) return;
    setDay(next);
    setSales("loading");
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Sales</ScreenHeading>
      <section aria-labelledby="sales-day" className={cardClass}>
        <DayPicker headingId="sales-day" day={day} onChange={handleDay} />
        {sales === "loading" && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        {sales === "failed" && (
          <>
            <p role="alert">
              The sales can’t be shown right now. Check your connection, or try again in a moment.
            </p>
            <Button
              className="h-12 w-full rounded-xl text-base"
              onClick={() => {
                setSales("loading");
                setAttempt((previous) => previous + 1);
              }}
            >
              Try again
            </Button>
          </>
        )}
        {typeof sales === "object" && sales.employees.length === 0 && (
          <div className="flex flex-col gap-1">
            <p className="font-medium">No employees yet</p>
            <p className="text-muted-foreground">Chair renters keep their own sales.</p>
            <a
              href="#workers"
              className="flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
            >
              Add an employee
            </a>
          </div>
        )}
        {typeof sales === "object" && sales.employees.length > 0 && (
          <SalesForm
            key={day}
            day={day}
            employees={sales.employees}
            initialTotals={sales.totals}
            closed={sales.closed}
            onUnsavedChange={onUnsavedChange}
            onLoginEnded={onLoginEnded}
          />
        )}
      </section>
    </>
  );
}
