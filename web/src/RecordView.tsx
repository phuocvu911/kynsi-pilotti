import { useEffect, useId, useState, type ReactNode } from "react";
import { fetchRecord, type Worker, type WorkerRecord } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { formatDate, formatMonth } from "@/lib/day";
import { describeState, openInvoice } from "@/lib/invoice";
import { kindNames } from "@/lib/kind";
import { formatEuros } from "@/lib/money";
import { formatPercentage } from "@/lib/percent";
import { amountClass, cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { ScreenHeading } from "@/ScreenHeading";

const outlineClass = "h-11 rounded-xl border-input bg-card px-4 text-base";

// Everything kept about one removed worker, such as for a tax inspector. Nothing can be changed.
export function RecordView({
  worker: { id, name, kind, lastDay },
  onBack,
  onLoginEnded,
}: {
  worker: Worker & { lastDay: string };
  onBack: () => void;
  onLoginEnded: () => void;
}) {
  const [record, setRecord] = useState<WorkerRecord | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetchRecord(id, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result === "loggedOut") onLoginEnded();
      else setRecord(result);
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]);

  return (
    <>
      <Button
        variant="outline"
        className={cn(
          outlineClass,
          "mb-4 h-auto min-h-11 max-w-full shrink py-2 whitespace-normal",
        )}
        onClick={onBack}
      >
        Back to the archive
      </Button>
      <ScreenHeading focusOnOpen breakWords>
        {name}
      </ScreenHeading>
      <p className="-mt-3 mb-5 text-muted-foreground">
        {kindNames[kind]}. Last day {formatDate(lastDay)}.
      </p>
      {record === "loading" && (
        <p role="status" className="text-muted-foreground">
          Loading…
        </p>
      )}
      {record === "failed" && (
        <div className="flex flex-col gap-3">
          <p role="alert">
            The record can’t be shown right now. Check your connection, or try again in a moment.
          </p>
          <Button
            className="h-12 w-full rounded-xl text-base"
            onClick={() => {
              setRecord("loading");
              setAttempt((previous) => previous + 1);
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {typeof record === "object" && (
        <div className="flex flex-col gap-5">
          {(kind === "employee" || record.months.length > 0) && <Months record={record} />}
          {(kind === "employee" || record.splits.length > 0) && (
            <Section title="Percentages" empty={record.splits.length === 0 && "No percentages"}>
              <ul role="list" className="-my-2 divide-y tabular-nums">
                {record.splits.toReversed().map(({ from, basisPoints }) => (
                  <li key={from} className="py-2">
                    {formatPercentage(basisPoints)} from {formatDate(from)}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {(kind === "employee" || record.corrections.length > 0) && (
            <Section
              title="Corrections"
              empty={record.corrections.length === 0 && "No corrections"}
            >
              <ul role="list" className="-my-2 divide-y">
                {record.corrections.toReversed().map((correction) => (
                  <li key={correction.id} className="py-2">
                    <Row label={formatDate(correction.day)} cents={correction.amountCents} />
                    <p className="text-sm text-muted-foreground">
                      Paid in {formatMonth(correction.paidMonth)}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {(kind === "chair_renter" || record.renter) && <RenterDetails record={record} />}
          {(kind === "chair_renter" || record.invoices.length > 0) && (
            <Invoices record={record} onLoginEnded={onLoginEnded} />
          )}
        </div>
      )}
    </>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  // What to say when there is nothing.
  empty: string | false;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cardClass}>
      <h2 id={id} className="text-lg font-medium">
        {title}
      </h2>
      {empty ? <p className="text-muted-foreground">{empty}</p> : children}
    </section>
  );
}

function Row({ label, cents }: { label: string; cents: number | null }) {
  return (
    <p className="flex flex-wrap justify-between gap-x-3 tabular-nums">
      <span>{label}</span>{" "}
      <span className={cn("ml-auto", amountClass)}>
        {cents === null ? "Not known" : formatEuros(cents)}
      </span>
    </p>
  );
}

function Months({ record: { months, sales } }: { record: WorkerRecord }) {
  return (
    <Section title="Sales and shares" empty={months.length === 0 && "No sales"}>
      <ul role="list" className="-my-3 divide-y">
        {months.toReversed().map((month) => {
          const days = sales.filter(({ day }) => day.startsWith(month.month));
          return (
            <li key={month.month} className="flex flex-col gap-1 py-3">
              <h3 className="font-medium">{formatMonth(month.month)}</h3>
              <p className="text-sm text-muted-foreground">
                {month.closed ? "Closed" : "Not closed yet"}
              </p>
              <Row label="Share" cents={month.shareCents} />
              <Row label="Sales with VAT" cents={month.salesCents} />
              {month.correctionCents !== 0 && (
                <Row label="Corrections with VAT" cents={month.correctionCents} />
              )}
              <Row
                label={`${month.correctionCents === 0 ? "Sales" : "Together"} without VAT`}
                cents={month.salesWithoutVatCents}
              />
              {month.missing && (
                <p className="font-medium">
                  No {month.missing.what === "vatRate" ? "VAT rate" : "percentage"} on{" "}
                  {formatDate(month.missing.day)}
                </p>
              )}
              {days.length > 0 && (
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium text-primary">
                    Daily sales
                  </summary>
                  <ul role="list" className="divide-y">
                    {days.map(({ day, amountCents }) => (
                      <li key={day} className="py-2">
                        <Row label={formatDate(day)} cents={amountCents} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function RenterDetails({ record: { renter } }: { record: WorkerRecord }) {
  return (
    <Section title="Details for rent invoices" empty={!renter && "No details entered"}>
      {renter && (
        <p className="wrap-anywhere">
          {renter.name}
          <br />
          {renter.businessId && (
            <>
              {renter.businessId}
              <br />
            </>
          )}
          {renter.street}, {renter.postalCode} {renter.city}
          <br />
          <span className="tabular-nums">{formatEuros(renter.rentCents)}</span> a month
          {renter.chargesVat ? " and VAT" : ", no VAT"}
        </p>
      )}
    </Section>
  );
}

function Invoices({
  record: { invoices },
  onLoginEnded,
}: {
  record: WorkerRecord;
  onLoginEnded: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function handleOpen(number: number) {
    setError(null);
    const result = await openInvoice(number);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "failed") {
      setError(`Invoice ${number} can’t be opened right now. Try again in a moment.`);
    }
  }

  return (
    <Section title="Invoices and credit notes" empty={invoices.length === 0 && "No invoices"}>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <ul role="list" className="flex flex-col gap-3">
        {invoices.map((invoice) => {
          const title = `${invoice.credits === null ? "Invoice" : "Credit note"} ${invoice.number}`;
          return (
            <li
              key={invoice.number}
              className="flex flex-col gap-3 rounded-2xl bg-secondary p-[16px]"
            >
              <div>
                <div className="font-medium">
                  <Row label={title} cents={invoice.totalCents} />
                </div>
                <p className="text-sm text-secondary-foreground">
                  For {formatMonth(invoice.month)}, made {formatDate(invoice.issuedOn)}
                </p>
                <p className="text-sm text-secondary-foreground">{describeState(invoice)}</p>
              </div>
              <Button
                variant="outline"
                className={outlineClass}
                onClick={() => void handleOpen(invoice.number)}
              >
                Open<span className="sr-only"> {title.toLowerCase()}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
