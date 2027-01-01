import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { removeSupplier, fetchSuppliers, type Supplier } from "@/api";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/ErrorMessage";
import { FormDialog } from "@/FormDialog";
import { OutdatedWarning } from "@/OutdatedWarning";
import { formatDate } from "@/lib/day";
import { formatEuros } from "@/lib/money";
import { cardClass, columnsClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { SavedPopup, type Saved } from "@/SavedPopup";
import { ScreenHeading } from "@/ScreenHeading";
import { SupplierForm } from "@/SupplierForm";
import { readyToLoad, track } from "@/useCounts";

// The shops the salon orders from.
export function Suppliers({
  focusOnOpen,
  confirmLeaving,
  onUnsavedChange,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean, question?: string) => void;
  onLoginEnded: () => void;
}) {
  const [suppliers, setSuppliers] = useState<Supplier[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  // The last try to load it again failed, so what is shown may be old.
  const [outdated, setOutdated] = useState(false);
  // One form at a time, so that only one can hold something unsaved. A new one, or the id of the
  // supplier that is changed.
  const [openForm, setOpenForm] = useState<string | null>(null);
  // The supplier that was just refused removal, as something is ordered from it.
  const [inUse, setInUse] = useState<string | null>(null);
  // The suppliers whose removal got no answer. The ref is for a load to see which there were when
  // it asked.
  const [notRemoved, setNotRemoved] = useState<ReadonlySet<string>>(new Set());
  const doubted = useRef<ReadonlySet<string>>(notRemoved);
  // The open form's save has got no answer.
  const unconfirmed = useRef(false);
  // Where the focus goes when the list has been loaded again.
  const focusAfterLoad = useRef<string | null>(null);
  const [sending, setSending] = useState(false);
  // What the pop-up says about the last thing done.
  const [done, setDone] = useState<Saved | null>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  function doubt(id: string, unsure: boolean) {
    const next = new Set(doubted.current);
    if (unsure) next.add(id);
    else next.delete(id);
    doubted.current = next;
    setNotRemoved(next);
  }

  useEffect(() => {
    const controller = new AbortController();
    // Not before a change is answered, or the list could show what was there before it.
    // Only a list asked for after a removal can settle it.
    let settles: ReadonlySet<string> = new Set();
    void readyToLoad()
      .then(() => {
        settles = doubted.current;
        return fetchSuppliers(controller.signal);
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result === "loggedOut") return onLoginEnded();
        // A list that is on the screen stays when loading it again fails.
        setSuppliers((previous) =>
          result === "failed" && typeof previous === "object" ? previous : result,
        );
        setOutdated(result === "failed");
        if (result !== "failed") settles.forEach((id) => doubt(id, false));
      });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Keeps what is on the screen until the new list is here.
  const reload = () => setAttempt((previous) => previous + 1);

  useEffect(() => {
    const id = focusAfterLoad.current;
    if (!id || typeof suppliers !== "object") return;
    focusAfterLoad.current = null;
    document.getElementById(id)?.focus();
  }, [suppliers]);

  // Nothing on the screen can be used until the new list is here.
  function load(focusId: string | null = null) {
    focusAfterLoad.current = focusId;
    setSuppliers("loading");
    reload();
    // What had the focus goes away.
    sectionRef.current?.focus();
  }

  const changing =
    typeof suppliers === "object" ? suppliers.find(({ id }) => id === openForm) : undefined;

  // A new one, or the id of a supplier.
  function toggle(form: string) {
    if (sending || !confirmLeaving()) return;
    setDone(null);
    setInUse(null);
    setOpenForm(openForm === form ? null : form);
    // The list may not show what the server has, and saving from it could undo the save.
    if (unconfirmed.current) load(form === "new" ? "add-supplier" : `change-${form}`);
  }

  function handleSaved(saved: Supplier) {
    const isNew = openForm === "new";
    setDone({ title: isNew ? "All done, it’s in!" : "Saved, looking good!", text: saved.name });
    // In its old place, or at the end, until the list is loaded again in the order of the names.
    setSuppliers((previous) => {
      if (typeof previous !== "object") return previous;
      return isNew
        ? [...previous, saved]
        : previous.map((other) => (other.id === saved.id ? saved : other));
    });
    // It has its answer now.
    unconfirmed.current = false;
    setOpenForm(null);
    // A change's window gives the focus back to the row. A new supplier's form is just gone.
    if (isNew) addRef.current?.focus();
    reload();
  }

  async function handleRemove({ id, name }: Supplier) {
    if (sending || !confirm(`Remove ${name}?`)) return;
    setSending(true);
    setDone(null);
    setInUse(null);
    doubt(id, false);
    const result = await track(removeSupplier(id));
    // The owner has left the screen meanwhile.
    if (!savedRef.current) return;
    setSending(false);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "inUse") setInUse(id);
    else if (result === "failed") doubt(id, true);
    else {
      setSuppliers((previous) =>
        typeof previous === "object" ? previous.filter((other) => other.id !== id) : previous,
      );
      // A list asked for earlier, and not here yet, would bring it back.
      reload();
      setDone({ title: "Removed", text: name, plain: true });
      // The button that had the focus is gone. The page must not scroll to the message.
      savedRef.current.focus({ preventScroll: true });
    }
  }

  const formProps = {
    sending,
    onSendingChange: setSending,
    onSaved: handleSaved,
    onUnanswered: (unanswered: boolean) => {
      unconfirmed.current = unanswered;
    },
    onUnsavedChange,
    onLoginEnded,
  };

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Suppliers</ScreenHeading>
      <section ref={sectionRef} aria-label="Suppliers" tabIndex={-1} className="outline-none">
        {suppliers === "loading" && (
          <p role="status" className={cn(cardClass, "lg:max-w-xl")}>
            Loading…
          </p>
        )}
        {suppliers === "failed" && (
          <div className={cn(cardClass, "lg:max-w-xl")}>
            <p role="alert">
              The suppliers can’t be shown right now. Check your connection, or try again in a
              moment.
            </p>
            <Button className="h-12 w-full rounded-xl text-base" onClick={() => load()}>
              Try again
            </Button>
          </div>
        )}
        {typeof suppliers === "object" && (
          <div className={columnsClass}>
            <div className={cardClass}>
              {outdated && <OutdatedWarning onRetry={reload} />}
              {suppliers.length === 0 ? (
                <p>Add the first shop you order from to keep its delivery terms here.</p>
              ) : (
                <ul role="list" aria-label="Suppliers" className="-my-3 divide-y">
                  {suppliers.map((supplier) => (
                    <SupplierRow
                      key={supplier.id}
                      supplier={supplier}
                      open={openForm === supplier.id}
                      sending={sending}
                      inUse={inUse === supplier.id}
                      notRemoved={notRemoved.has(supplier.id)}
                      onChange={() => toggle(supplier.id)}
                      onRemove={() => void handleRemove(supplier)}
                    />
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-col gap-5">
              <Button
                ref={addRef}
                id="add-supplier"
                variant="outline"
                aria-expanded={openForm === "new"}
                disabled={sending}
                focusableWhenDisabled
                className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50"
                onClick={() => toggle("new")}
              >
                {openForm === "new" ? "Close the form" : "Add a supplier"}
              </Button>
              {openForm === "new" && (
                <div className={cardClass}>
                  <SupplierForm formId="new-supplier" {...formProps} />
                </div>
              )}
            </div>
          </div>
        )}
      </section>
      <SavedPopup ref={savedRef} message={done} />
      {changing && (
        <FormDialog
          key={changing.id}
          title={`Change ${changing.name}`}
          busy={sending}
          onClose={() => toggle(changing.id)}
          // After a save that got no answer the list is loaded again, and its buttons with it.
          returnFocus={() =>
            unconfirmed.current
              ? sectionRef.current
              : document.getElementById(`change-${changing.id}`)
          }
        >
          <SupplierForm formId={`supplier-${changing.id}`} supplier={changing} {...formProps} />
        </FormDialog>
      )}
    </>
  );
}

function arrives(days: number): string {
  if (days === 0) return "Arrives the same day";
  return days === 1 ? "Arrives in 1 day" : `Arrives in ${days} days`;
}

function shipping({ shippingFeeCents, freeShippingCents }: Supplier): string {
  if (shippingFeeCents === 0) return "Free shipping";
  const fee = `Shipping ${formatEuros(shippingFeeCents)}`;
  return freeShippingCents === null ? fee : `${fee}, free from ${formatEuros(freeShippingCents)}`;
}

function SupplierRow({
  supplier,
  open,
  sending,
  inUse,
  notRemoved,
  onChange,
  onRemove,
}: {
  supplier: Supplier;
  // Its window is open.
  open: boolean;
  sending: boolean;
  inUse: boolean;
  // Its removal got no answer.
  notRemoved: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  const { id, name } = supplier;
  return (
    <li className="flex flex-col gap-1 py-3">
      <h2 className="text-lg font-medium wrap-anywhere">{name}</h2>
      <p>{arrives(supplier.leadTimeDays)}</p>
      <p>{shipping(supplier)}</p>
      <p className="text-sm text-muted-foreground">
        Terms checked {formatDate(supplier.termsCheckedOn)}
      </p>
      <div className="flex flex-wrap gap-[8px]">
        <Button
          id={`change-${id}`}
          variant="outline"
          aria-label={`Change ${name}`}
          aria-haspopup="dialog"
          // Saving could bring back one whose removal got no answer.
          disabled={sending || notRemoved}
          focusableWhenDisabled
          className="h-auto min-h-[48px] rounded-xl border-input bg-card px-[10px] text-base aria-disabled:opacity-50"
          onClick={onChange}
        >
          Change
        </Button>
        <Button
          variant="ghost"
          aria-label={`Remove ${name}`}
          disabled={sending || open}
          focusableWhenDisabled
          className="h-[48px] w-[44px] rounded-xl text-muted-foreground aria-disabled:opacity-50"
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-5" />
        </Button>
      </div>
      {(inUse || notRemoved) && (
        <ErrorMessage>
          {inUse
            ? `Not removed. Something in your inventory is ordered from ${name}.`
            : "Could not confirm that this is removed. Check your connection, then try again."}
        </ErrorMessage>
      )}
    </li>
  );
}
