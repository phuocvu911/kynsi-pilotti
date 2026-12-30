import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from "react";
import { saveCost, type Cost, type ReceiptValues } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { ReceiptScan, type ScanState } from "@/ReceiptScan";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, addMonths, formatDate, today } from "@/lib/day";
import { centsToInput, inputToCents } from "@/lib/money";
import { inputToBasisPoints } from "@/lib/percent";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

const maxCents = 10_000_000;
const maxNameLength = 100;

// As it is typed in the field.
const rateToInput = (basisPoints: number) => String(basisPoints / 100).replace(".", ",");

const leaveQuestion = "This cost may or may not be saved. Leave anyway?";

type Field = "name" | "amount" | "rate" | "day";

// As a sentence names them.
const fieldNames: Record<Field, string> = {
  name: "the name",
  amount: "the amount",
  rate: "the VAT rate",
  day: "the day",
};
const list = new Intl.ListFormat("en-GB");

// A new cost, or the changes to one.
export function CostForm({
  formId,
  cost,
  newDay,
  sending,
  onSendingChange,
  onUnsavedChange,
  onSaved,
  onSent,
  onFocusLost,
  onLoginEnded,
}: {
  formId: string;
  // The one that is changed, or nothing for a new one.
  cost?: Cost;
  // The day a new cost starts with.
  newDay: string;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onUnsavedChange: (unsaved: boolean, question?: string) => void;
  onSaved: (cost: Cost) => void;
  // The server may have changed the costs, also when its answer got lost.
  onSent: () => void;
  // The form went away while the focus was in it.
  onFocusLost: () => void;
  onLoginEnded: () => void;
}) {
  // A new cost keeps its id, so that sending it again can't add it twice.
  const [id] = useState(() => cost?.id ?? crypto.randomUUID());
  const [initial] = useState(() => ({
    name: cost?.name ?? "",
    amount: cost ? centsToInput(cost.amountCents) : "",
    rate: cost ? rateToInput(cost.vatBasisPoints) : "25,5",
    day: cost?.day ?? newDay,
  }));
  const [typed, setTyped] = useState(initial);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    amount: useRef<HTMLInputElement>(null),
    rate: useRef<HTMLInputElement>(null),
    day: useRef<HTMLInputElement>(null),
  };
  const formRef = useRef<HTMLFormElement>(null);
  const [scan, setScan] = useState<ScanState>({});
  // What scans have put in the fields.
  const scanned = useRef<Partial<typeof initial>>({});
  const [saving, setSaving] = useState(false);
  // What was sent when no answer came back. It may be saved, so it is sent again as it is until an
  // answer does come: the same id makes that safe however often it happens.
  const [unconfirmed, setUnconfirmed] = useState<Cost | null>(null);
  const scanning = scan.scanning === true;
  // Nothing can be saved, or must change, while a scan is on its way.
  const locked = sending || scanning || unconfirmed !== null;
  const unsaved =
    saving ||
    unconfirmed !== null ||
    Object.entries(typed).some(([key, value]) => value !== initial[key as Field]);
  // A later month could not be shown.
  const lastDay = addDays(`${addMonths(today().slice(0, 7), 1)}-01`, -1);

  // Before the form leaves the page, while it can still be seen where the focus is.
  useLayoutEffect(() => {
    const form = formRef.current;
    return () => {
      if (form?.contains(document.activeElement)) onFocusLost();
    };
    // Only when it goes away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onUnsavedChange(unsaved, unconfirmed ? leaveQuestion : undefined);
    return () => onUnsavedChange(false);
  }, [unsaved, unconfirmed, onUnsavedChange]);

  // When it is left without an answer, the list is loaded again.
  useEffect(() => {
    if (unconfirmed) return () => onSent();
    // Only when it is left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unconfirmed]);

  // A value that was not read must not leave one behind that looks as if it was on this receipt,
  // such as the usual VAT rate, today, or what was read from another one. What the owner typed
  // stays.
  function fillIn({ name, day, amountCents, vatBasisPoints }: ReceiptValues): string {
    const read = {
      name,
      amount: amountCents === null ? null : centsToInput(amountCents),
      rate: vatBasisPoints === null ? null : rateToInput(vatBasisPoints),
      day,
    };
    const next = { ...typed };
    const unread: Field[] = [];
    for (const key of Object.keys(fieldNames) as Field[]) {
      const value = read[key];
      if (value !== null) {
        next[key] = scanned.current[key] = value;
        continue;
      }
      if (typed[key] === initial[key] || typed[key] === scanned.current[key]) next[key] = "";
      if (next[key] === "") unread.push(key);
    }
    setTyped(next);
    const sentences = ["Filled in from the receipt. Check it before you save."];
    if (unread.length > 0) {
      sentences.push(`Could not read ${list.format(unread.map((key) => fieldNames[key]))}.`);
    }
    if (next.rate === "") {
      sentences.push("If the receipt has several VAT rates, add a cost for each.");
    }
    return sentences.join(" ");
  }

  function refuse(field: Field, text: string): undefined {
    setError({ field, text });
    refs[field].current?.focus();
  }

  // The cost as typed, or nothing when a field can't be saved.
  function typedCost(): Cost | undefined {
    // Any whitespace becomes a plain space, the only kind the server takes.
    const name = typed.name.replaceAll(/\s/g, " ").trim();
    const amountCents = inputToCents(typed.amount);
    const vatBasisPoints = inputToBasisPoints(typed.rate);
    const { day } = typed;
    if (name === "") return refuse("name", "Not saved. Write a name, such as Gel and supplies.");
    if (Array.from(name).length > maxNameLength) {
      return refuse("name", "Not saved. Keep the name to 100 characters.");
    }
    if (amountCents === null || amountCents === 0 || amountCents > maxCents) {
      return refuse("amount", "Not saved. Enter an amount like 25,10, and at most 100 000 €.");
    }
    if (vatBasisPoints === null) {
      return refuse(
        "rate",
        "Not saved. Enter a rate from 0 to 100, like 25,5. Write 0 for no VAT.",
      );
    }
    // An earlier year is a typing mistake, such as 0026.
    if (day < "2000-01-01" || day > lastDay) {
      return refuse("day", `Not saved. Choose a day from 2000 to ${formatDate(lastDay)}.`);
    }
    return { id, day, name, amountCents, vatBasisPoints };
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || scanning) return;
    setScan({});
    const sent = unconfirmed ?? typedCost();
    if (!sent) return;
    setError(null);
    setSaving(true);
    onSendingChange(true);
    const result = await saveCost(sent);
    onSendingChange(false);
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    setSaving(false);
    if (result === "loggedOut") return onLoginEnded();
    onSent();
    if (result === "ok") onSaved(sent);
    else if (result === "invalid") {
      setUnconfirmed(null);
      refuse("name", "Not saved. The name has a character that can’t be saved.");
    } else {
      setUnconfirmed(sent);
      setError({
        text: "Could not confirm that this is saved. Try again before you change anything.",
      });
    }
  }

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
    "aria-describedby": error?.field === key ? `${formId}-error` : undefined,
  });
  // Read-only, not disabled, so that a screen reader can still read the fields.
  const fieldClass = cn(inputClass, "read-only:border-dashed read-only:bg-secondary");
  const suffixClass =
    "pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground";

  return (
    <form
      ref={formRef}
      id={formId}
      noValidate
      className="@container flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      {!cost && (
        <ReceiptScan
          formId={formId}
          state={scan}
          // Stopping one stays possible while another cost is removed.
          disabled={!scanning && (sending || unconfirmed !== null)}
          onStateChange={(next) => {
            // What was said about saving is old news, and two alerts at once are too many.
            if (next.scanning) setError(null);
            setScan(next);
          }}
          onRead={fillIn}
          onLoginEnded={onLoginEnded}
        />
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-name`}>Name</Label>
        <Input {...field("name")} enterKeyHint="next" className={fieldClass} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-amount`}>Amount with VAT</Label>
        <div className="relative">
          <Input
            {...field("amount")}
            inputMode="decimal"
            className={cn(fieldClass, "pr-9 text-right tabular-nums")}
          />
          <span aria-hidden="true" className={suffixClass}>
            €
          </span>
        </div>
        <p className="text-sm text-muted-foreground">As on the receipt.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex w-28 max-w-full shrink-0 flex-col gap-2">
          <Label htmlFor={`${formId}-rate`}>VAT rate</Label>
          <div className="relative">
            <Input
              {...field("rate")}
              inputMode="decimal"
              className={cn(fieldClass, "pr-9 text-right tabular-nums")}
            />
            <span aria-hidden="true" className={suffixClass}>
              %
            </span>
          </div>
        </div>
        {/* On a narrow phone the day takes a row of its own, to show all of it. */}
        <div className="flex min-w-0 grow basis-36 flex-col gap-2">
          <Label htmlFor={`${formId}-day`}>Day</Label>
          <Input
            {...field("day")}
            type="date"
            max={lastDay}
            // With large text on a narrow phone the whole day fits only without the picker
            // icon and with some of the card's padding. A tap still opens the picker.
            className={cn(
              fieldClass,
              "min-w-0 @max-[10rem]:-mx-[20px] @max-[10rem]:w-[calc(100%+40px)] @max-[10rem]:px-[4px] @max-[10rem]:[&::-webkit-calendar-picker-indicator]:hidden",
            )}
          />
        </div>
      </div>
      {error && <ErrorMessage id={`${formId}-error`}>{error.text}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending || scanning}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {saving ? "Sending…" : unconfirmed ? "Try again" : "Save cost"}
      </Button>
    </form>
  );
}
