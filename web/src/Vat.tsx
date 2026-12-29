import { useEffect, useState } from "react";
import {
  fetchVat,
  fetchVatRates,
  removeVatRate,
  saveVatRate,
  type Percentage,
  type VatEstimate,
} from "@/api";
import { Button } from "@/components/ui/button";
import { formatDate, today } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { amountClass, cardClass, totalClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { PercentageSetting } from "@/PercentageSetting";
import { ScreenHeading } from "@/ScreenHeading";
import { Unknown } from "@/Split";

// The estimated VAT of a month, and the VAT rate.
export function Vat({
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
  const [month, setMonth] = useState(thisMonth);
  const [estimate, setEstimate] = useState<VatEstimate | "loading" | "failed">("loading");
  // Not about the month, so they and their form stay while another month loads.
  const [rates, setRates] = useState<Percentage[] | null>(null);
  // The last try to load each one failed, so what is shown of it may be old.
  const [estimateFailed, setEstimateFailed] = useState(false);
  const [ratesFailed, setRatesFailed] = useState(false);
  // A change was sent, and the numbers from after it have not arrived.
  const [updating, setUpdating] = useState(false);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([fetchVat(month, signal), fetchVatRates(signal)]).then(
      ([nextEstimate, nextRates]) => {
        if (signal.aborted) return;
        if (nextEstimate === "loggedOut" || nextRates === "loggedOut") {
          onLoginEnded();
          return;
        }
        // Once both have answered, one that failed does not hold back the other.
        if (nextEstimate !== "failed") setEstimate(nextEstimate);
        else setEstimate((previous) => (previous === "loading" ? "failed" : previous));
        if (nextRates !== "failed") setRates(nextRates);
        setEstimateFailed(nextEstimate === "failed");
        setRatesFailed(nextRates === "failed");
        setUpdating(false);
      },
    );
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, attempt]);

  const load = () => setAttempt((previous) => previous + 1);

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>VAT</ScreenHeading>
      <div className="flex flex-col gap-5">
        <section aria-labelledby="vat-month" className={cardClass}>
          <MonthPicker
            id="vat-month"
            month={month}
            lastMonth={thisMonth}
            onChange={(next) => {
              setMonth(next);
              setEstimate("loading");
            }}
          >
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
                The VAT can’t be shown right now. Check your connection, or try again in a moment.
              </p>
              <Button
                className="h-12 w-full rounded-xl text-base"
                onClick={() => {
                  setEstimate("loading");
                  load();
                }}
              >
                Try again
              </Button>
            </>
          )}
          {typeof estimate === "object" && (
            <>
              {estimateFailed && <OutdatedWarning what="This estimate" onRetry={load} />}
              <Estimate estimate={estimate} />
            </>
          )}
        </section>
        {/* Without rates it waits for the estimate, whose card says that loading failed. */}
        {(rates || (ratesFailed && typeof estimate === "object")) && (
          <section aria-labelledby="vat-rate" className={cardClass}>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 id="vat-rate" className="text-lg font-medium">
                  VAT rate
                </h2>
                {/* Stays on the page while empty, or screen readers miss it. */}
                <p role="status" className="text-sm text-muted-foreground">
                  {updating && "Updating the numbers…"}
                </p>
              </div>
              {rates ? (
                <>
                  {ratesFailed && <OutdatedWarning what="The VAT rate" onRetry={load} />}
                  <PercentageSetting
                    of="vat"
                    list={rates}
                    onSave={saveVatRate}
                    onRemove={removeVatRate}
                    open={open}
                    onToggle={() => {
                      if (confirmLeaving()) setOpen((previous) => !previous);
                    }}
                    sending={sending}
                    onSendingChange={setSending}
                    onUnsavedChange={onUnsavedChange}
                    onSent={() => {
                      setUpdating(true);
                      load();
                    }}
                    onLoginEnded={onLoginEnded}
                  />
                </>
              ) : (
                <>
                  <p role="alert">
                    The VAT rate can’t be shown right now. Check your connection, or try again in a
                    moment.
                  </p>
                  <Button className="h-12 w-full rounded-xl text-base" onClick={load}>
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

function Estimate({ estimate }: { estimate: VatEstimate }) {
  const { salesCents, salesVatCents, rentCents, rentVatCents, noRateOn } = estimate;
  // Both are whole cents as they are, so adding them rounds nothing.
  const totalCents = salesVatCents === null ? null : salesVatCents + rentVatCents;
  const rows = [
    { label: "Sales with VAT", cents: salesCents },
    { label: "VAT in sales", cents: salesVatCents },
    { label: "Invoiced rent without VAT", cents: rentCents },
    { label: "VAT on rent", cents: rentVatCents },
  ];
  return (
    <>
      {/* A large amount goes below its label on a narrow phone. */}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">Estimated VAT</span>{" "}
        <span className={totalClass}>
          {totalCents === null ? <Unknown /> : formatEuros(totalCents)}
        </span>
      </p>
      {noRateOn && <p className="font-medium">No VAT rate on {formatDate(noRateOn)}</p>}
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
      <p className="text-sm text-muted-foreground">
        This is an estimate. VAT on your purchases is not taken off, and your accountant files the
        real one.
      </p>
    </>
  );
}
