import { Check } from "lucide-react";
import { useState } from "react";
import { saveSales, type Worker } from "@/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centsToInput, inputToCents } from "@/lib/money";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

// One employee's total for a day. It is saved when the owner leaves the field.
export function SalesRow({
  day,
  employee,
  savedCents,
  onSaved,
  onLoginEnded,
}: {
  day: string;
  employee: Worker;
  savedCents: number | undefined;
  onSaved: (cents: number) => void;
  onLoginEnded: () => void;
}) {
  const [text, setText] = useState(savedCents === undefined ? "" : centsToInput(savedCents));
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const id = `sales-${employee.id}`;

  async function handleBlur() {
    const cents = inputToCents(text);
    if (cents === null || cents === savedCents) return;
    setState("saving");
    const result = await saveSales(day, { workerId: employee.id, amountCents: cents });
    if (result === "loggedOut") onLoginEnded();
    else if (result === "ok") {
      setState("saved");
      onSaved(cents);
    }
  }

  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <Label htmlFor={id} className="block text-lg font-medium wrap-anywhere">
            {employee.name}
          </Label>
          <span role="status" className="text-sm text-muted-foreground">
            {state === "saving" && "Saving…"}
            {state === "saved" && (
              <span className="flex items-center gap-1">
                <Check aria-hidden="true" className="size-4" />
                Saved
              </span>
            )}
          </span>
        </div>
        <div className="relative w-36 shrink-0">
          <Input
            id={id}
            value={text}
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            className={cn(inputClass, "pr-9 text-right text-lg tabular-nums md:text-lg")}
            onChange={(event) => {
              setText(event.target.value);
              setState("idle");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={() => void handleBlur()}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
          >
            €
          </span>
        </div>
      </div>
    </li>
  );
}
