import { useState, type SubmitEvent } from "react";
import { saveSupplier, type Supplier } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputToCents } from "@/lib/money";
import { cleanName } from "@/lib/name";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { inputToCount, track } from "@/useCounts";

// A new supplier.
export function SupplierForm({
  formId,
  sending,
  onSendingChange,
  onSaved,
  onLoginEnded,
}: {
  formId: string;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onSaved: (supplier: Supplier) => void;
  onLoginEnded: () => void;
}) {
  // A new supplier keeps its id, so that sending it again can't add it twice.
  const [id] = useState(() => crypto.randomUUID());
  const [typed, setTyped] = useState({
    name: "",
    days: "",
    fee: "",
    freeFrom: "",
    checked: todayInFinland(),
  });

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const supplier = {
      id,
      name: cleanName(typed.name),
      leadTimeDays: inputToCount(typed.days) ?? 0,
      shippingFeeCents: inputToCents(typed.fee) ?? 0,
      freeShippingCents: inputToCents(typed.freeFrom),
      termsCheckedOn: typed.checked,
    };
    onSendingChange(true);
    const result = await track(saveSupplier(supplier));
    onSendingChange(false);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "ok") onSaved(supplier);
  }

  const field = (key: keyof typeof typed) => ({
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [key]: event.target.value }),
    autoComplete: "off",
  });

  return (
    <form
      id={formId}
      aria-label="New supplier"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-name`}>Name</Label>
        <Input {...field("name")} autoCapitalize="words" className={inputClass} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-days`}>Delivery time in days</Label>
        <Input
          {...field("days")}
          inputMode="numeric"
          className={cn(inputClass, "text-right tabular-nums")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-fee`}>Shipping fee</Label>
        <Input
          {...field("fee")}
          inputMode="decimal"
          className={cn(inputClass, "text-right tabular-nums")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-freeFrom`}>Free shipping from</Label>
        <Input
          {...field("freeFrom")}
          inputMode="decimal"
          className={cn(inputClass, "text-right tabular-nums")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-checked`}>Terms checked on</Label>
        <Input {...field("checked")} type="date" className={inputClass} />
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
