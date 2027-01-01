import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { ErrorMessage } from "@/ErrorMessage";
import { saveSupplier, type Supplier } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centsToInput, inputToCents } from "@/lib/money";
import { cleanName } from "@/lib/name";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { inputToCount, track } from "@/useCounts";

const maxNameLength = 100;
const maxDays = 365;
const maxCents = 10_000_000;

const leaveQuestion = "This supplier may or may not be saved. Leave anyway?";

type Field = "name" | "days" | "fee" | "freeFrom" | "checked";

// A new supplier, or the changes to one.
export function SupplierForm({
  formId,
  supplier,
  sending,
  onSendingChange,
  onSaved,
  onUnanswered,
  onUnsavedChange,
  onLoginEnded,
}: {
  formId: string;
  // The one that is changed, or nothing for a new one.
  supplier?: Supplier;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onSaved: (supplier: Supplier) => void;
  // A save has got no answer, until the form is gone or an answer comes.
  onUnanswered: (unanswered: boolean) => void;
  onUnsavedChange: (unsaved: boolean, question?: string) => void;
  onLoginEnded: () => void;
}) {
  // A new supplier keeps its id, so that sending it again can't add it twice.
  const [id] = useState(() => supplier?.id ?? crypto.randomUUID());
  const [initial] = useState(() => ({
    name: supplier?.name ?? "",
    days: supplier ? String(supplier.leadTimeDays) : "",
    fee: supplier ? centsToInput(supplier.shippingFeeCents) : "",
    freeFrom: supplier?.freeShippingCents == null ? "" : centsToInput(supplier.freeShippingCents),
    checked: supplier?.termsCheckedOn ?? todayInFinland(),
  }));
  const [typed, setTyped] = useState(initial);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    days: useRef<HTMLInputElement>(null),
    fee: useRef<HTMLInputElement>(null),
    freeFrom: useRef<HTMLInputElement>(null),
    checked: useRef<HTMLInputElement>(null),
  };
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  // What was sent when no answer came back. It may be saved, so it is sent again as it is until an
  // answer does come: the same id makes that safe however often it happens.
  const [unconfirmed, setUnconfirmed] = useState<Supplier | null>(null);
  const locked = sending || unconfirmed !== null;
  const unsaved =
    saving ||
    unconfirmed !== null ||
    Object.entries(typed).some(([key, value]) => value !== initial[key as Field]);

  useEffect(() => {
    onUnsavedChange(unsaved, unconfirmed ? leaveQuestion : undefined);
    return () => onUnsavedChange(false);
  }, [unsaved, unconfirmed, onUnsavedChange]);

  useEffect(() => {
    if (!unconfirmed) return;
    onUnanswered(true);
    return () => onUnanswered(false);
    // onUnanswered changes on every render, and says the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unconfirmed]);

  function refuse(field: Field, text: string): undefined {
    setError({ field, text: `Not saved. ${text}` });
    refs[field].current?.focus();
  }

  // The supplier as typed, or nothing when a field can't be saved.
  function read(): Supplier | undefined {
    const name = cleanName(typed.name);
    const leadTimeDays = inputToCount(typed.days);
    const shippingFeeCents = inputToCents(typed.fee);
    // Empty means that shipping is never free.
    const never = typed.freeFrom.trim() === "";
    const freeShippingCents = never ? null : inputToCents(typed.freeFrom);
    const { checked } = typed;
    if (name === "") return refuse("name", "Write a name, such as Tukku.");
    if (Array.from(name).length > maxNameLength) {
      return refuse("name", "Keep the name to 100 characters.");
    }
    if (leadTimeDays === null || leadTimeDays > maxDays) {
      return refuse("days", "Enter whole days from 0 to 365.");
    }
    if (shippingFeeCents === null || shippingFeeCents > maxCents) {
      return refuse("fee", "Enter a fee like 9,90, at most 100 000 €. Write 0 if free.");
    }
    if (
      !never &&
      (freeShippingCents === null || freeShippingCents === 0 || freeShippingCents > maxCents)
    ) {
      return refuse(
        "freeFrom",
        "Enter an amount from 0,01 to 100 000 €, or leave it empty if shipping is never free.",
      );
    }
    if (checked < "2000-01-01" || checked > todayInFinland()) {
      return refuse("checked", "Choose a day from 2000 to today.");
    }
    return {
      id,
      name,
      leadTimeDays,
      shippingFeeCents,
      freeShippingCents,
      termsCheckedOn: checked,
    };
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const sent = unconfirmed ?? read();
    if (!sent) return;
    setError(null);
    setSaving(true);
    onSendingChange(true);
    const result = await track(saveSupplier(sent));
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    setSaving(false);
    onSendingChange(false);
    if (result === "loggedOut") return onLoginEnded();
    if (result === "failed") {
      setUnconfirmed(sent);
      submitRef.current?.focus();
      return;
    }
    if (result === "ok") return onSaved(sent);
    // The server has answered that it did not save it.
    setUnconfirmed(null);
    if (result === "nameTaken") refuse("name", `There is already a supplier called ${sent.name}.`);
    else if (result === "invalidName") {
      refuse("name", "The name has a character that can’t be saved.");
    } else setError({ text: "Not saved. Check what you typed, and the day your device shows." });
  }

  // Their hints, which stay beside an error.
  const hinted: Partial<Record<Field, boolean>> = { days: true, fee: true, freeFrom: true };
  const describedBy = (key: Field) =>
    [error?.field === key && `${formId}-error`, hinted[key] && `${formId}-${key}-hint`]
      .filter(Boolean)
      .join(" ") || undefined;

  const field = (key: Field) => ({
    ref: refs[key],
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: { target: { value: string } }) => {
      // Some phones open the day picker of a read-only field.
      if (!locked) setTyped({ ...typed, [key]: event.target.value });
    },
    readOnly: locked,
    autoComplete: "off",
    "aria-invalid": error?.field === key,
    "aria-describedby": describedBy(key),
  });
  // Read-only, not disabled, so that a screen reader can still read the fields.
  const fieldClass = cn(inputClass, "read-only:border-dashed read-only:bg-secondary");
  const numberClass = cn(fieldClass, "text-right tabular-nums");
  const suffixClass =
    "pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground";
  const errorFor = (key?: Field) =>
    error &&
    error.field === key && <ErrorMessage id={`${formId}-error`}>{error.text}</ErrorMessage>;

  return (
    <form
      ref={formRef}
      id={formId}
      aria-label={supplier ? `Change ${supplier.name}` : "New supplier"}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-name`}>Name</Label>
        <Input {...field("name")} autoCapitalize="sentences" className={fieldClass} />
        {errorFor("name")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-days`}>Delivery time in days</Label>
        <Input {...field("days")} inputMode="numeric" className={numberClass} />
        <p id={`${formId}-days-hint`} className="text-sm text-muted-foreground">
          From your order until it arrives.
        </p>
        {errorFor("days")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-fee`}>
          Shipping fee
          {/* The sign in the field is not read out. */}
          <span className="sr-only"> in euros</span>
        </Label>
        <div className="relative">
          <Input {...field("fee")} inputMode="decimal" className={cn(numberClass, "pr-9")} />
          <span aria-hidden="true" className={suffixClass}>
            €
          </span>
        </div>
        <p id={`${formId}-fee-hint`} className="text-sm text-muted-foreground">
          With VAT.
        </p>
        {errorFor("fee")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-freeFrom`}>
          Free shipping from
          {/* The sign in the field is not read out. */}
          <span className="sr-only"> in euros</span>
        </Label>
        <div className="relative">
          <Input {...field("freeFrom")} inputMode="decimal" className={cn(numberClass, "pr-9")} />
          <span aria-hidden="true" className={suffixClass}>
            €
          </span>
        </div>
        <p id={`${formId}-freeFrom-hint`} className="text-sm text-muted-foreground">
          With VAT. Leave empty if shipping is never free.
        </p>
        {errorFor("freeFrom")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-checked`}>Terms checked on</Label>
        <Input {...field("checked")} type="date" max={todayInFinland()} className={fieldClass} />
        {supplier && (
          <Button
            type="button"
            variant="outline"
            disabled={locked || typed.checked === todayInFinland()}
            focusableWhenDisabled
            className="h-auto min-h-11 self-start rounded-xl border-input bg-card px-4 text-base whitespace-normal aria-disabled:opacity-50"
            onClick={() => setTyped({ ...typed, checked: todayInFinland() })}
          >
            Checked today
          </Button>
        )}
        {errorFor("checked")}
      </div>
      {errorFor()}
      {unconfirmed && !saving && (
        <ErrorMessage>
          Could not confirm that this is saved. Try again before you change anything.
        </ErrorMessage>
      )}
      <Button
        ref={submitRef}
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base"
      >
        {saving ? "Sending…" : unconfirmed ? "Try again" : "Save supplier"}
      </Button>
    </form>
  );
}

// The server takes no day after today in Finland, which a device elsewhere may be past.
function todayInFinland(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date());
}
