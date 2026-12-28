import { useEffect, useState } from "react";
import { fetchSales, fetchWorkers, type Worker } from "@/api";
import { Button } from "@/components/ui/button";
import { formatDay, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { cardClass } from "@/lib/styles";
import { SalesRow } from "@/SalesRow";
import { ScreenHeading } from "@/ScreenHeading";

interface DaySales {
  employees: Worker[];
  // Saved cents by employee id.
  totals: Map<number, number>;
}

export function Sales({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [day] = useState(today);
  const [sales, setSales] = useState<DaySales | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([fetchWorkers(signal), fetchSales(day, signal)]).then(([workers, totals]) => {
      if (signal.aborted) return;
      if (workers === "loggedOut" || totals === "loggedOut") onLoginEnded();
      else if (workers === "failed" || totals === "failed") setSales("failed");
      else {
        setSales({
          employees: workers.filter(({ kind }) => kind === "employee"),
          totals: new Map(totals.map(({ workerId, amountCents }) => [workerId, amountCents])),
        });
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, attempt]);

  function handleSaved(workerId: number, amountCents: number) {
    setSales((previous) =>
      typeof previous === "string"
        ? previous
        : { ...previous, totals: new Map(previous.totals).set(workerId, amountCents) },
    );
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Sales</ScreenHeading>
      <section aria-labelledby="sales-day" className={cardClass}>
        <h2 id="sales-day" className="text-lg font-medium">
          {formatDay(day)}
        </h2>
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
          <>
            <p className="-mt-3 text-sm text-muted-foreground">
              What each employee sold, with VAT. It saves by itself.
            </p>
            <ul role="list" className="flex flex-col gap-4">
              {sales.employees.map((employee) => (
                <SalesRow
                  key={employee.id}
                  day={day}
                  employee={employee}
                  savedCents={sales.totals.get(employee.id)}
                  onSaved={(cents) => handleSaved(employee.id, cents)}
                  onLoginEnded={onLoginEnded}
                />
              ))}
            </ul>
            <p className="flex items-baseline justify-between gap-3 border-t pt-4">
              <span className="font-medium">Day total</span>
              <span className="text-2xl font-semibold tabular-nums">
                {formatEuros([...sales.totals.values()].reduce((sum, cents) => sum + cents, 0))}
              </span>
            </p>
          </>
        )}
      </section>
    </>
  );
}
