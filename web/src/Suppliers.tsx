import { useEffect, useRef, useState } from "react";
import { fetchSuppliers, type Supplier } from "@/api";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { cardClass, columnsClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { SavedPopup, type Saved } from "@/SavedPopup";
import { ScreenHeading } from "@/ScreenHeading";
import { SupplierForm } from "@/SupplierForm";
import { readyToLoad } from "@/useCounts";

// The shops the salon orders from.
export function Suppliers({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [suppliers, setSuppliers] = useState<Supplier[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  // What the pop-up says about the last thing done.
  const [done, setDone] = useState<Saved | null>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    // Not before a change is answered, or the list could show what was there before it.
    void readyToLoad()
      .then(() => fetchSuppliers(controller.signal))
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result === "loggedOut") return onLoginEnded();
        setSuppliers(result);
      });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function handleSaved({ name }: Supplier) {
    setDone({ title: "All done, it’s in!", text: name });
    setAdding(false);
    setAttempt((previous) => previous + 1);
    addRef.current?.focus();
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Suppliers</ScreenHeading>
      {suppliers === "loading" && (
        <p role="status" className={cn(cardClass, "lg:max-w-xl")}>
          Loading…
        </p>
      )}
      {typeof suppliers === "object" && (
        <div className={columnsClass}>
          <div className={cardClass}>
            {suppliers.length === 0 ? (
              <p>Add the first shop you order from to keep its delivery terms here.</p>
            ) : (
              <ul role="list" aria-label="Suppliers" className="-my-3 divide-y">
                {suppliers.map((supplier) => (
                  <SupplierRow key={supplier.id} supplier={supplier} />
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-5">
            <Button
              ref={addRef}
              variant="outline"
              aria-expanded={adding}
              disabled={sending}
              focusableWhenDisabled
              className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50"
              onClick={() => {
                setDone(null);
                setAdding(!adding);
              }}
            >
              {adding ? "Close the form" : "Add a supplier"}
            </Button>
            {adding && (
              <div className={cardClass}>
                <SupplierForm
                  formId="new-supplier"
                  sending={sending}
                  onSendingChange={setSending}
                  onSaved={handleSaved}
                  onLoginEnded={onLoginEnded}
                />
              </div>
            )}
          </div>
        </div>
      )}
      <SavedPopup ref={savedRef} message={done} />
    </>
  );
}

const arrives = (days: number) => `Arrives in ${days} days`;

const shipping = ({ shippingFeeCents, freeShippingCents }: Supplier) =>
  `Shipping ${formatEuros(shippingFeeCents)}, free from ${formatEuros(freeShippingCents ?? 0)}`;

function SupplierRow({ supplier }: { supplier: Supplier }) {
  return (
    <li className="flex flex-col gap-1 py-3">
      <h2 className="text-lg font-medium wrap-anywhere">{supplier.name}</h2>
      <p>{arrives(supplier.leadTimeDays)}</p>
      <p>{shipping(supplier)}</p>
      <p className="text-sm text-muted-foreground">
        Terms checked {formatDate(supplier.termsCheckedOn)}
      </p>
    </li>
  );
}
