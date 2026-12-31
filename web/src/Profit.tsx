import { useRef, useState } from "react";
import {
  fetchEmployerCostRates,
  fetchProfit,
  fetchShares,
  fetchWorkers,
  removeEmployerCostRate,
  saveEmployerCostRate,
  type ProfitEstimate,
} from "@/api";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { amountClass, cardClass, columnsClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { PercentageSetting } from "@/PercentageSetting";
import { ScreenHeading } from "@/ScreenHeading";
import { Unknown } from "@/Split";
import { useMonth } from "@/useMonth";

const linkClass =
  "flex min-h-11 items-center text-left font-medium text-primary underline underline-offset-4";

// A removed employee is not on the Workers screen, so their percentage is set on the split.
async function fetchEstimate(
  month: string,
  signal: AbortSignal,
): Promise<(ProfitEstimate & { percentageOnSplit?: boolean }) | "loggedOut" | "failed"> {
  const estimate = await fetchProfit(month, signal);
  if (typeof estimate !== "object" || estimate.missing?.what !== "percentage") return estimate;
  const [shares, workers] = await Promise.all([fetchShares(month, signal), fetchWorkers(signal)]);
  if (shares === "loggedOut" || workers === "loggedOut") return "loggedOut";
  if (shares === "failed" || workers === "failed") return "failed";
  const removed = new Set(workers.filter(({ lastDay }) => lastDay).map(({ id }) => id));
  const percentageOnSplit = shares.some(
    ({ workerId, missing }) => missing?.what === "percentage" && removed.has(workerId),
  );
  return { ...estimate, percentageOnSplit };
}

// The estimated profit of a month, and what the employer pays on top of pay.
export function Profit({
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
  const {
    thisMonth,
    month,
    changeMonth,
    data: estimate,
    dataFailed: estimateFailed,
    setting: rates,
    settingFailed: ratesFailed,
    updating,
    reload,
    retry,
    changed,
  } = useMonth(fetchEstimate, onLoginEnded, fetchEmployerCostRates);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const ratesHeadingRef = useRef<HTMLHeadingElement>(null);
  const toggle = () => {
    if (confirmLeaving()) setOpen((previous) => !previous);
  };
  const ratesWarning = ratesFailed && (
    <OutdatedWarning what="The employer cost rate" onRetry={reload} />
  );

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Profit</ScreenHeading>
      <div className={columnsClass}>
        <section aria-labelledby="profit-month" className={cardClass}>
          <MonthPicker id="profit-month" month={month} lastMonth={thisMonth} onChange={changeMonth}>
            {month === thisMonth && (
              <p className="text-sm text-muted-foreground">So far this month</p>
            )}
          </MonthPicker>
          {estimate === "loading" && (
            <p role="status" className="text-muted-foreground">
              Loading…
            </p>
          )}
          {estimate === "failed" && (
            <>
              <p role="alert">
                The profit can’t be shown right now. Check your connection, or try again in a
                moment.
              </p>
              <Button className="h-12 w-full rounded-xl text-base" onClick={retry}>
                Try again
              </Button>
            </>
          )}
          {typeof estimate === "object" && (
            <>
              {estimateFailed && <OutdatedWarning what="This estimate" onRetry={reload} />}
              <Estimate
                estimate={estimate}
                month={month}
                current={month === thisMonth}
                onSetEmployerCosts={() => ratesHeadingRef.current?.focus()}
              />
            </>
          )}
        </section>
        {/* Without rates it waits for the estimate, whose card says that loading failed. */}
        {(rates || (ratesFailed && typeof estimate === "object")) && (
          <section aria-labelledby="employer-costs" className={cardClass}>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2
                  ref={ratesHeadingRef}
                  id="employer-costs"
                  tabIndex={-1}
                  className="text-lg font-medium outline-none"
                >
                  Employer costs
                </h2>
                {/* Stays on the page while empty, or screen readers miss it. */}
                <p role="status" className="text-sm text-muted-foreground">
                  {updating && "Updating the numbers…"}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">
                On top of pay, for pension and insurances. The rate on the first day of a month
                counts for that month.
              </p>
              {rates ? (
                <>
                  {/* The window covers this, so it says it there instead. */}
                  {!open && ratesWarning}
                  <PercentageSetting
                    of="employerCosts"
                    list={rates}
                    warning={ratesWarning}
                    onSave={saveEmployerCostRate}
                    onRemove={removeEmployerCostRate}
                    open={open}
                    onToggle={toggle}
                    onClose={toggle}
                    sending={sending}
                    onSendingChange={setSending}
                    onUnsavedChange={onUnsavedChange}
                    onSent={changed}
                    onLoginEnded={onLoginEnded}
                  />
                </>
              ) : (
                <>
                  <p role="alert">
                    The employer cost rate can’t be shown right now. Check your connection, or try
                    again in a moment.
                  </p>
                  <Button className="h-12 w-full rounded-xl text-base" onClick={reload}>
                    Try again
                  </Button>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function Estimate({
  estimate,
  month,
  current,
  onSetEmployerCosts,
}: {
  estimate: ProfitEstimate & { percentageOnSplit?: boolean };
  month: string;
  current: boolean;
  onSetEmployerCosts: () => void;
}) {
  const { salesCents, rentCents, payCents, employerCostsCents, costsCents, profitCents, missing } =
    estimate;
  // Taken off, so that the rows add up to the profit.
  const minus = (cents: number | null) => cents && -cents;
  const rows = [
    { label: "Sales without VAT", cents: salesCents },
    { label: "Rent without VAT", cents: rentCents },
    { label: "Pay", cents: minus(payCents) },
    { label: "Employer costs", cents: minus(employerCostsCents) },
    { label: "Costs without VAT", cents: minus(costsCents) },
  ];
  return (
    <>
      {/* A large amount goes below its label on a narrow phone. */}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">
          Estimated {profitCents !== null && profitCents < 0 ? "loss" : "profit"}
        </span>{" "}
        <span className={totalClass}>
          {profitCents === null ? <Unknown /> : formatEuros(profitCents)}
        </span>
      </p>
      {missing?.what === "vatRate" && (
        <p className="font-medium">No VAT rate on {formatDate(missing.day)}</p>
      )}
      {missing?.what === "percentage" && (
        <div>
          <p className="font-medium">No percentage on {formatDate(missing.day)}</p>
          <a
            href={`#${estimate.percentageOnSplit ? "split" : "workers"}/${month}`}
            className={linkClass}
          >
            Set a percentage
          </a>
        </div>
      )}
      {missing?.what === "employerCostRate" && (
        <div>
          <p className="font-medium">No employer cost rate on {formatDate(missing.day)}</p>
          <button type="button" className={linkClass} onClick={onSetEmployerCosts}>
            Set the employer costs
          </button>
        </div>
      )}
      <dl className="flex flex-col gap-2 border-t pt-4 tabular-nums">
        {rows.map(({ label, cents }) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="grow basis-24 text-muted-foreground">{label}</dt>
            <dd className={cn("ml-auto shrink-0 font-medium", amountClass)}>
              {cents === null ? <Unknown /> : formatEuros(cents)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">
        {current && <p>Rent counts once it is invoiced, and costs once they are typed in.</p>}
        <p>This is an estimate, not bookkeeping.</p>
      </div>
    </>
  );
}
