import { useRef, useState } from "react";
import {
  fetchEmployerCostRates,
  fetchProfit,
  removeEmployerCostRate,
  saveEmployerCostRate,
  type ProfitEstimate,
} from "@/api";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { cardClass } from "@/lib/styles";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { PercentageSetting } from "@/PercentageSetting";
import { ScreenHeading } from "@/ScreenHeading";
import { Unknown } from "@/Split";
import { useMonth } from "@/useMonth";

const linkClass =
  "flex min-h-11 items-center text-left font-medium text-primary underline underline-offset-4";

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
  } = useMonth(fetchProfit, onLoginEnded, fetchEmployerCostRates);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const ratesHeadingRef = useRef<HTMLHeadingElement>(null);

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Profit</ScreenHeading>
      <div className="flex flex-col gap-5">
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
                  {ratesFailed && (
                    <OutdatedWarning what="The employer cost rate" onRetry={reload} />
                  )}
                  <PercentageSetting
                    of="employerCosts"
                    list={rates}
                    onSave={saveEmployerCostRate}
                    onRemove={removeEmployerCostRate}
                    open={open}
                    onToggle={() => {
                      if (confirmLeaving()) setOpen((previous) => !previous);
                    }}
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
  current,
  onSetEmployerCosts,
}: {
  estimate: ProfitEstimate;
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
    <div className="@container flex flex-col gap-5">
      {/* A large amount goes below its label on a narrow phone, and shrinks only if it must. */}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">
          Estimated {profitCents !== null && profitCents < 0 ? "loss" : "profit"}
        </span>{" "}
        <span className="ml-auto text-[min(2.25rem,12cqw)] font-semibold whitespace-nowrap tabular-nums">
          {profitCents === null ? <Unknown /> : formatEuros(profitCents)}
        </span>
      </p>
      {missing?.what === "vatRate" && (
        <div>
          <p className="font-medium">No VAT rate on {formatDate(missing.day)}</p>
          <a href="#vat" className={linkClass}>
            Set a VAT rate
          </a>
        </div>
      )}
      {missing?.what === "percentage" && (
        <div>
          <p className="font-medium">No percentage on {formatDate(missing.day)}</p>
          <a href="#workers" className={linkClass}>
            Set a percentage
          </a>
        </div>
      )}
      {missing?.what === "employerCostRate" && (
        <div>
          <p className="font-medium">No employer cost rate on {formatDate(missing.day)}</p>
          <button type="button" className={linkClass} onClick={onSetEmployerCosts}>
            Set the employer costs below
          </button>
        </div>
      )}
      <dl className="flex flex-col gap-2 border-t pt-4 tabular-nums">
        {rows.map(({ label, cents }) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="grow basis-24 text-muted-foreground">{label}</dt>
            <dd className="ml-auto shrink-0 text-[min(1em,9cqw)] font-medium">
              {cents === null ? <Unknown /> : formatEuros(cents)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">
        {current && <p>Rent counts once it is invoiced, and costs once they are typed in.</p>}
        <p>This is an estimate, not bookkeeping.</p>
      </div>
    </div>
  );
}
