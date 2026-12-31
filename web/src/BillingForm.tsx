import { useEffect, useId, useRef, useState, type SubmitEvent } from "react";
import { saveBusiness, saveRenter, type Business, type Renter } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatIban } from "@/lib/iban";
import { centsToInput, inputToCents } from "@/lib/money";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const maxRentCents = 10_000_000;

const fields = [
  { name: "name", label: "Name on invoices" },
  { name: "businessId", label: "Business ID" },
  { name: "street", label: "Street address" },
  { name: "postalCode", label: "Postal code" },
  { name: "city", label: "City" },
  { name: "iban", label: "Bank account (IBAN)" },
  { name: "rent", label: "Rent for a month, without VAT" },
] as const;

type Field = (typeof fields)[number]["name"];
type Typed = Record<Field, string>;

const latin = "with Latin letters, in at most 100 characters";
const fieldErrors: Record<Field, string> = {
  name: `Not saved. Write the name ${latin}.`,
  businessId: "Not saved. Check the business ID. It looks like 1234567-1.",
  street: `Not saved. Write the street address ${latin}.`,
  postalCode: "Not saved. Write the postal code with 5 digits.",
  city: `Not saved. Write the city ${latin}.`,
  iban: "Not saved. Check the bank account. One of its characters is wrong or missing.",
  rent: "Not saved. Enter a rent like 500 or 512,50, and at most 100 000 €.",
};

function toTyped(details: Business | Renter | null): Typed {
  return {
    name: details?.name ?? "",
    businessId: details?.businessId ?? "",
    street: details?.street ?? "",
    postalCode: details?.postalCode ?? "",
    city: details?.city ?? "",
    iban: details && "iban" in details ? formatIban(details.iban) : "",
    rent: details && "rentCents" in details ? centsToInput(details.rentCents) : "",
  };
}

// What invoices say about the salon, or about a chair renter when it has their workerId.
export function BillingForm({
  id,
  workerId,
  details,
  onSendingChange,
  onUnsavedChange,
  onSaved,
  onSent,
  onLoginEnded,
}: {
  id: string;
  workerId?: number;
  details: Business | Renter | null;
  onSendingChange: (sending: boolean) => void;
  onUnsavedChange: (unsaved: boolean) => void;
  onSaved: () => void;
  // Gets the details once they are saved. The server may also have saved them when its answer got lost.
  onSent: (saved: Business | Renter | null) => void;
  onLoginEnded: () => void;
}) {
  const isRenter = workerId !== undefined;
  const [before] = useState(() => ({
    typed: toTyped(details),
    chargesVat: details && "chargesVat" in details ? details.chargesVat : true,
  }));
  const [typed, setTyped] = useState(before.typed);
  const [chargesVat, setChargesVat] = useState(before.chargesVat);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useId();
  const unsaved =
    sending ||
    chargesVat !== before.chargesVat ||
    fields.some(({ name }) => typed[name] !== before.typed[name]);

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  useEffect(() => {
    onSendingChange(sending);
    return () => onSendingChange(false);
  }, [sending, onSendingChange]);

  function refuse(field: Field) {
    setError({ field, text: fieldErrors[field] });
    const input = formRef.current?.elements.namedItem(field);
    if (input instanceof HTMLElement) input.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const { iban, rent, ...address } = typed;
    const rentCents = inputToCents(rent);
    if (isRenter && (rentCents === null || rentCents === 0 || rentCents > maxRentCents)) {
      refuse("rent");
      return;
    }
    setSending(true);
    setError(null);
    const business = { ...address, iban: iban.replaceAll(/\s/g, "").toUpperCase() };
    const renter = { ...address, rentCents: rentCents ?? 0, chargesVat };
    const result = isRenter ? await saveRenter(workerId, renter) : await saveBusiness(business);
    const saved = result === "ok" ? (isRenter ? renter : business) : null;
    // The owner has left the form meanwhile.
    if (!formRef.current) {
      onSent(saved);
      return;
    }
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (typeof result === "object") {
      refuse(result.field === "rentCents" ? "rent" : (result.field as Field));
      return;
    }
    if (result === "ok") onSaved();
    else {
      setError({
        text: "Could not confirm that this is saved. Check your connection, then save again.",
      });
    }
    onSent(saved);
  }

  return (
    <form
      ref={formRef}
      id={id}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      {fields
        .filter(({ name }) => name !== (isRenter ? "iban" : "rent"))
        .map(({ name, label }) => (
          <div key={name} className="flex flex-col gap-2">
            <Label htmlFor={`${id}-${name}`}>
              {label}
              {isRenter && name === "businessId" && ", if they have one"}
            </Label>
            <div className="relative">
              <Input
                id={`${id}-${name}`}
                name={name}
                value={typed[name]}
                onChange={(event) => setTyped({ ...typed, [name]: event.target.value })}
                readOnly={sending}
                inputMode={
                  name === "rent" ? "decimal" : name === "postalCode" ? "numeric" : undefined
                }
                // The browser would offer the owner's own address for a renter.
                autoComplete="off"
                autoCapitalize={name === "iban" ? "characters" : undefined}
                aria-invalid={error?.field === name}
                aria-describedby={error?.field === name ? errorId : undefined}
                className={cn(inputClass, name === "rent" && "pr-9 text-right tabular-nums")}
              />
              {name === "rent" && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
                >
                  €
                </span>
              )}
            </div>
          </div>
        ))}
      {isRenter && (
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input
            type="checkbox"
            checked={chargesVat}
            disabled={sending}
            onChange={(event) => setChargesVat(event.target.checked)}
            className="size-6 shrink-0 accent-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/80"
          />
          Add VAT to the rent
        </label>
      )}
      {error && <ErrorMessage id={errorId}>{error.text}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
