import { useEffect, useRef, useState } from "react";
import {
  cancelInvoice,
  fetchBusiness,
  fetchInvoices,
  fetchRenters,
  fetchSession,
  fetchWorkers,
  makeInvoice,
  type Business,
  type Invoice,
  type Renter,
} from "@/api";
import { BillingForm } from "@/BillingForm";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { addMonths, formatDate, formatMonth, today } from "@/lib/day";
import { formatIban } from "@/lib/iban";
import { formatEuros } from "@/lib/money";
import { nameOf } from "@/lib/name";
import { amountClass, cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { MonthPicker } from "@/MonthPicker";
import { OutdatedWarning } from "@/OutdatedWarning";
import { ScreenHeading } from "@/ScreenHeading";

interface ChairRenter {
  id: number;
  name: string;
  // Their last day at the salon, only when they have been removed.
  lastDay?: string;
  details: Renter | null;
}

interface Loaded {
  business: Business | null;
  renters: ChairRenter[];
  invoices: Invoice[];
}

const outlineClass =
  "h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base aria-disabled:opacity-50";

// Neither a credit note nor cancelled by one.
const isValid = ({ credits, creditedBy }: Invoice) => credits === null && creditedBy === null;

// The invoices for the chair renters' rent, and what they say about the salon and each renter.
export function Rent({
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
  const [loaded, setLoaded] = useState<Loaded | "loading" | "failed">("loading");
  // What is on screen could not be loaded again after a change.
  const [outdated, setOutdated] = useState(false);
  // One form at a time, so that only one can hold something unsaved.
  const [openForm, setOpenForm] = useState<number | "business" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      fetchBusiness(signal),
      fetchRenters(signal),
      fetchWorkers(signal),
      fetchInvoices(signal),
    ]).then(([business, renters, workers, invoices]) => {
      if (signal.aborted) return;
      if (
        business === "loggedOut" ||
        renters === "loggedOut" ||
        workers === "loggedOut" ||
        invoices === "loggedOut"
      ) {
        onLoginEnded();
      } else if (
        business === "failed" ||
        renters === "failed" ||
        workers === "failed" ||
        invoices === "failed"
      ) {
        // Keeps what is already shown, because its form may hold something unsaved.
        setLoaded((previous) => (previous === "loading" ? "failed" : previous));
        setOutdated(true);
      } else {
        const byId = new Map(workers.map((worker) => [worker.id, worker]));
        setLoaded({
          business: business.business,
          renters: renters.map(({ workerId, details }) => ({
            id: workerId,
            name: byId.get(workerId)?.name ?? "Unknown chair renter",
            lastDay: byId.get(workerId)?.lastDay,
            details,
          })),
          invoices,
        });
        setOutdated(false);
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const load = () => setAttempt((previous) => previous + 1);

  // A removed renter is there up to the month of their last day, and later only with an invoice.
  const isBillable = ({ lastDay }: ChairRenter) => !lastDay || month <= lastDay.slice(0, 7);
  const renters =
    typeof loaded === "object"
      ? loaded.renters.filter(
          (renter) =>
            isBillable(renter) ||
            loaded.invoices.some(
              (invoice) => invoice.workerId === renter.id && invoice.month === month,
            ),
        )
      : [];

  // Shows what was saved at once, so that the form can't put older details back.
  function handleDetailsSent(form: number | "business", saved: Business | Renter | null) {
    setLoaded((previous) => {
      if (!saved || typeof previous !== "object") return previous;
      if ("iban" in saved) return { ...previous, business: saved };
      const renters = previous.renters.map((renter) =>
        renter.id === form ? { ...renter, details: saved } : renter,
      );
      return { ...previous, renters };
    });
    load();
  }

  const detailsProps = (form: number | "business") => ({
    open: openForm === form,
    onToggle: () => {
      if (confirmLeaving()) setOpenForm(openForm === form ? null : form);
    },
    onSaved: () => setOpenForm(null),
    onSent: (saved: Business | Renter | null) => handleDetailsSent(form, saved),
    onUnsavedChange,
    onLoginEnded,
  });

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Rent</ScreenHeading>
      <div className="flex flex-col gap-5">
        <section aria-labelledby="rent-month" className={cardClass}>
          <MonthPicker
            id="rent-month"
            month={month}
            // Rent can be billed one month ahead.
            lastMonth={addMonths(thisMonth, 1)}
            onChange={(next) => {
              if (!confirmLeaving()) return;
              setOpenForm(null);
              setMonth(next);
            }}
          />
          {loaded === "loading" && (
            <p role="status" className="text-muted-foreground">
              Loading…
            </p>
          )}
          {loaded === "failed" && (
            <>
              <p role="alert">
                The invoices can’t be shown right now. Check your connection, or try again in a
                moment.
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
          {typeof loaded === "object" && (
            <>
              {outdated && <OutdatedWarning onRetry={load} />}
              {renters.length === 0 && loaded.renters.length > 0 ? (
                <p className="text-lg font-medium">No chair renters in this month</p>
              ) : renters.length === 0 ? (
                <div className="flex flex-col gap-1">
                  <p className="text-lg font-medium">No chair renters yet</p>
                  <a
                    href="#workers"
                    className="flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
                  >
                    Add a chair renter
                  </a>
                </div>
              ) : (
                <>
                  {!loaded.business && (
                    <p className="text-muted-foreground">
                      Enter your business details below before the first invoice.
                    </p>
                  )}
                  <ul role="list" aria-label="Chair renters" className="-my-5 divide-y">
                    {renters.map((renter) => (
                      <li key={renter.id} className="flex flex-col gap-4 py-5">
                        <Details
                          // A new one for each month, so that "Saved" does not follow along.
                          key={`details-${month}`}
                          title={nameOf(renter)}
                          what={`details for ${renter.name}`}
                          workerId={renter.id}
                          details={renter.details}
                          {...detailsProps(renter.id)}
                        >
                          {renter.details && (
                            <p className="text-muted-foreground tabular-nums">
                              <span className={amountClass}>
                                {formatEuros(renter.details.rentCents)}
                              </span>
                              {describeVat(renter.details)}
                            </p>
                          )}
                        </Details>
                        <Invoices
                          key={month}
                          month={month}
                          renter={renter}
                          invoices={loaded.invoices.filter(
                            (invoice) => invoice.workerId === renter.id && invoice.month === month,
                          )}
                          canMake={
                            isBillable(renter) && loaded.business !== null && openForm !== renter.id
                          }
                          onSent={load}
                          onLoginEnded={onLoginEnded}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
        {typeof loaded === "object" && (
          <section className={cardClass}>
            <Details
              key={month}
              title="Your business"
              what="business details"
              details={loaded.business}
              {...detailsProps("business")}
            >
              {loaded.business && (
                <p className="text-muted-foreground wrap-anywhere">
                  {loaded.business.name}
                  <br />
                  {loaded.business.businessId}
                  <br />
                  {loaded.business.street}, {loaded.business.postalCode} {loaded.business.city}
                  <br />
                  <span className="tabular-nums">{formatIban(loaded.business.iban)}</span>
                </p>
              )}
            </Details>
          </section>
        )}
      </div>
    </>
  );
}

const describeVat = ({ chargesVat }: Renter) => (chargesVat ? " and VAT" : ", no VAT");

function describeRent(renter: Renter): string {
  return `${formatEuros(renter.rentCents)}${describeVat(renter)}`;
}

// The details on invoices, and a form that opens below them to change them.
function Details({
  title,
  what,
  open,
  onToggle,
  onSaved,
  children,
  ...formProps
}: {
  title: string;
  what: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
} & Omit<React.ComponentProps<typeof BillingForm>, "id">) {
  const formId = `details-${formProps.workerId ?? "business"}`;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 grow basis-16">
          <h3 className="text-lg font-medium wrap-anywhere">{title}</h3>
          {children}
        </div>
        <Button
          ref={toggleRef}
          variant="outline"
          aria-expanded={open}
          aria-controls={open ? formId : undefined}
          className={cn(
            outlineClass,
            "ml-auto h-auto min-h-11 max-w-full shrink py-2 whitespace-normal",
          )}
          onClick={() => {
            setSaved(false);
            onToggle();
          }}
        >
          {open ? (
            <>
              Close<span className="sr-only"> the form</span>
            </>
          ) : (
            <>
              {formProps.details ? "Change" : "Enter"}
              <span className="sr-only"> {what}</span>
              {!formProps.details && <span aria-hidden="true"> details</span>}
            </>
          )}
        </Button>
      </div>
      {open && (
        <BillingForm
          {...formProps}
          id={formId}
          onSaved={() => {
            onSaved();
            setSaved(true);
            // The form that had the focus is gone.
            toggleRef.current?.focus();
          }}
        />
      )}
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="font-medium empty:-mt-4">
        {saved && "Saved"}
      </p>
    </div>
  );
}

// One renter's invoices and credit notes for a month.
function Invoices({
  month,
  renter,
  invoices,
  canMake,
  onSent,
  onLoginEnded,
}: {
  month: string;
  renter: ChairRenter;
  // The newest first.
  invoices: Invoice[];
  canMake: boolean;
  // The server may have made an invoice, also when its answer got lost.
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  const [sending, setSending] = useState(false);
  // An invoice to make, or the number of one to cancel, whose answer got lost.
  const [unconfirmed, setUnconfirmed] = useState<number | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const valid = invoices.find(isValid);

  // The answer got lost, but the list shows that the invoice was made or cancelled.
  if (!sending && unconfirmed !== null) {
    if (unconfirmed === "new" ? valid : valid?.number !== unconfirmed) {
      setUnconfirmed(null);
      setError(null);
      setDone(unconfirmed === "new" ? "Invoice made" : `Invoice ${unconfirmed} cancelled`);
    }
  }

  async function send(what: number | "new", change: () => ReturnType<typeof makeInvoice>) {
    setSending(true);
    setUnconfirmed(null);
    setError(null);
    setDone(null);
    const result = await change();
    // The owner has left the month meanwhile.
    if (!statusRef.current) {
      onSent();
      return;
    }
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (result === "ok") {
      setDone(what === "new" ? "Invoice made" : `Invoice ${what} cancelled`);
      // The button that had the focus goes away.
      statusRef.current.focus();
    } else if (result === "failed") {
      setUnconfirmed(what);
      setError(
        `Could not confirm that the invoice is ${what === "new" ? "made" : "cancelled"}. Check your connection, then try again.`,
      );
    } else setError(`Not ${what === "new" ? "made" : "cancelled"}: ${result.refused}.`);
    onSent();
  }

  function handleMake(details: Renter) {
    if (sending) return;
    const question = [
      `Make an invoice for ${renter.name} for ${formatMonth(month)}, ${describeRent(details)}?`,
      "An invoice can’t be changed or deleted. A wrong one is cancelled with a credit note.",
    ].join("\n\n");
    if (confirm(question)) void send("new", () => makeInvoice(renter.id, month));
  }

  function handleCancel({ number, totalCents }: Invoice) {
    if (sending) return;
    const question = [
      `Cancel invoice ${number} for ${renter.name}, ${formatEuros(totalCents)}?`,
      "This makes a credit note. Send it to them too. It can’t be undone, but you can make a new invoice.",
    ].join("\n\n");
    if (confirm(question)) void send(number, () => cancelInvoice(number));
  }

  async function handleOpen(number: number) {
    if (unconfirmed === null) setError(null);
    // Safari only allows a new tab right after the tap, so it opens before the login is checked.
    const tab = window.open("", "_blank");
    // Opening the file can't refresh the login by itself.
    const session = await fetchSession(new AbortController().signal);
    if (session.status === "loggedIn" && tab) {
      tab.location.href = `/api/invoices/${number}/pdf`;
      return;
    }
    tab?.close();
    if (session.status === "loggedOut") onLoginEnded();
    else setError(`Invoice ${number} can’t be opened right now. Try again in a moment.`);
  }

  return (
    <>
      {invoices.length > 0 && (
        <ul role="list" aria-label={`Invoices for ${renter.name}`} className="flex flex-col gap-3">
          {invoices.map((invoice) => {
            const title = `${invoice.credits === null ? "Invoice" : "Credit note"} ${invoice.number}`;
            return (
              <li
                key={invoice.number}
                className="flex flex-col gap-3 rounded-2xl bg-secondary p-[16px]"
              >
                <div>
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-medium">
                    <span>{title}</span>{" "}
                    <span className={cn("ml-auto shrink-0 tabular-nums", amountClass)}>
                      {formatEuros(invoice.totalCents)}
                    </span>
                  </p>
                  <p className="text-sm text-secondary-foreground">{describeState(invoice)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className={`${outlineClass} flex-1`}
                    onClick={() => void handleOpen(invoice.number)}
                  >
                    Open<span className="sr-only"> {title.toLowerCase()}</span>
                  </Button>
                  {isValid(invoice) && (
                    <Button
                      variant="outline"
                      disabled={sending}
                      focusableWhenDisabled
                      className={`${outlineClass} flex-1`}
                      onClick={() => handleCancel(invoice)}
                    >
                      Cancel<span className="sr-only"> {title.toLowerCase()}</span>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {canMake && renter.details && !valid && (
        <Button
          disabled={sending}
          focusableWhenDisabled
          className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
          onClick={() => renter.details && handleMake(renter.details)}
        >
          {sending ? "Sending…" : "Make invoice"}
          <span className="sr-only"> for {renter.name}</span>
        </Button>
      )}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="text-center font-medium outline-none empty:-mt-4"
      >
        {done}
      </p>
    </>
  );
}

function describeState({ credits, creditedBy, dueOn }: Invoice): string {
  if (credits !== null) return `Cancels invoice ${credits}`;
  if (creditedBy !== null) return `Cancelled by credit note ${creditedBy}`;
  return dueOn ? `Due ${formatDate(dueOn)}` : "";
}
