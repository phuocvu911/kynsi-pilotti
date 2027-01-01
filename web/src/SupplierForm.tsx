import { useRef, useState, type SubmitEvent } from "react";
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

type Field = "name" | "days" | "fee" | "freeFrom" | "checked";

// A new supplier, or the changes to one.
export function SupplierForm({
  formId,
  supplier,
  sending,
  onSendingChange,
  onSaved,
  onLoginEnded,
}: {
  formId: string;
  // The one that is changed, or nothing for a new one.
  supplier?: Supplier;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onSaved: (supplier: Supplier) => void;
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
  const [error, setError] = useState<{ text: string; field: Field } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    days: useRef<HTMLInputElement>(null),
    fee: useRef<HTMLInputElement>(null),
    freeFrom: useRef<HTMLInputElement>(null),
    checked: useRef<HTMLInputElement>(null),
  };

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
    const sent = read();
    if (!sent) return;
    setError(null);
    onSendingChange(true);
    const result = await track(saveSupplier(sent));
    onSendingChange(false);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "ok") onSaved(sent);
    else if (result === "nameTaken")
      refuse("name", `There is already a supplier called ${sent.name}.`);
    else if (result === "invalid") refuse("name", "The name has a character that can’t be saved.");
  }

  const field = (key: Field) => ({
    ref: refs[key],
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [key]: event.target.value }),
    autoComplete: "off",
    "aria-invalid": error?.field === key,
    "aria-describedby": error?.field === key ? `${formId}-error` : undefined,
  });
  const numberClass = cn(inputClass, "text-right tabular-nums");
  const suffixClass =
    "pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground";
  const errorFor = (key: Field) =>
    error?.field === key && <ErrorMessage id={`${formId}-error`}>{error.text}</ErrorMessage>;

  return (
    <form
      id={formId}
      aria-label={supplier ? `Change ${supplier.name}` : "New supplier"}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-name`}>Name</Label>
        <Input {...field("name")} autoCapitalize="sentences" className={inputClass} />
        {errorFor("name")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-days`}>Delivery time in days</Label>
        <Input {...field("days")} inputMode="numeric" className={numberClass} />
        <p className="text-sm text-muted-foreground">From your order until it arrives.</p>
        {errorFor("days")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-fee`}>Shipping fee</Label>
        <div className="relative">
          <Input {...field("fee")} inputMode="decimal" className={cn(numberClass, "pr-9")} />
          <span aria-hidden="true" className={suffixClass}>
            €
          </span>
        </div>
        <p className="text-sm text-muted-foreground">With VAT.</p>
        {errorFor("fee")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-freeFrom`}>Free shipping from</Label>
        <div className="relative">
          <Input {...field("freeFrom")} inputMode="decimal" className={cn(numberClass, "pr-9")} />
          <span aria-hidden="true" className={suffixClass}>
            €
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          With VAT. Leave empty if shipping is never free.
        </p>
        {errorFor("freeFrom")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-checked`}>Terms checked on</Label>
        <Input {...field("checked")} type="date" max={todayInFinland()} className={inputClass} />
        {supplier && (
          <Button
            type="button"
            variant="outline"
            disabled={typed.checked === todayInFinland()}
            focusableWhenDisabled
            className="h-auto min-h-11 self-start rounded-xl border-input bg-card px-4 text-base whitespace-normal aria-disabled:opacity-50"
            onClick={() => setTyped({ ...typed, checked: todayInFinland() })}
          >
            Checked today
          </Button>
        )}
        {errorFor("checked")}
      </div>
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base"
      >
        Save supplier
      </Button>
    </form>
  );
}

// The server takes no day after today in Finland, which a device elsewhere may be past.
function todayInFinland(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date());
}
