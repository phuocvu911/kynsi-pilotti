import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SubmitEvent,
} from "react";
import {
  fetchSuppliers,
  removeOrderDetails,
  saveOrderDetails,
  type Item,
  type OrderDetails,
  type Supplier,
} from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import type { FormState } from "@/ItemForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centsToInput, inputToCents } from "@/lib/money";
import { cleanName } from "@/lib/name";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import {
  changesAnswered,
  formatCount,
  inputToCount,
  maxCount,
  readyToLoad,
  track,
} from "@/useCounts";

// As the server has them.
const maxGelSystemLength = 50;
const maxPackPriceCents = 10_000_000;

const units = { ml: "ml", pieces: "pieces", bottles: "bottles" };

type NumberField = "safetyStock" | "canOrderPoint" | "targetLevel" | "packSize";
type Field = "supplierId" | NumberField | "price" | "gelSystem";

// Which supplier a used up item comes from, its limits and its pack.
export function OrderDetailsForm({
  formId,
  item,
  sending,
  onSendingChange,
  onStateChange,
  onSaved,
  onGone,
  onLoginEnded,
}: {
  formId: string;
  item: Item;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onStateChange: (state: FormState) => void;
  // Saved, or removed.
  onSaved: (removed: boolean) => void;
  // The item has been removed elsewhere.
  onGone: (item: { id: string; name: string }) => void;
  onLoginEnded: () => void;
}) {
  const [initial] = useState(() => {
    const details = item.orderDetails;
    const number = (value?: number) => (value === undefined ? "" : String(value));
    return {
      supplierId: details?.supplierId ?? "",
      safetyStock: number(details?.safetyStock),
      canOrderPoint: number(details?.canOrderPoint),
      targetLevel: number(details?.targetLevel),
      packSize: number(details?.packSize),
      price: details ? centsToInput(details.packPriceCents) : "",
      gelSystem: details?.gelSystem ?? "",
      flammable: details?.flammable ?? false,
    };
  });
  const [typed, setTyped] = useState(initial);
  const [suppliers, setSuppliers] = useState<Supplier[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  // What was sent when no answer came back. It may be done, so only the same is sent again.
  const [unconfirmed, setUnconfirmed] = useState<OrderDetails | "remove" | null>(null);
  const locked = sending || unconfirmed !== null;
  const submitRef = useRef<HTMLButtonElement>(null);
  // A try has got no answer. Whether it arrived stays unknown, also when a later one is refused.
  const [doubted, setDoubted] = useState(false);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const supplierRef = useRef<HTMLSelectElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const suppliersLinkRef = useRef<HTMLAnchorElement>(null);
  const refs = {
    supplierId: supplierRef,
    safetyStock: useRef<HTMLInputElement>(null),
    canOrderPoint: useRef<HTMLInputElement>(null),
    targetLevel: useRef<HTMLInputElement>(null),
    packSize: useRef<HTMLInputElement>(null),
    price: useRef<HTMLInputElement>(null),
    gelSystem: useRef<HTMLInputElement>(null),
  };
  const changed = Object.entries(typed).some(
    ([key, value]) => value !== initial[key as keyof typeof initial],
  );
  const state: FormState = saving || doubted ? "unconfirmed" : changed ? "typed" : null;

  // Not after the next paint: a window closed before that would close without asking.
  useLayoutEffect(() => {
    onStateChange(state);
    return () => onStateChange(null);
  }, [state, onStateChange]);

  useEffect(() => {
    const controller = new AbortController();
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

  const loaded = typeof suppliers === "object";
  const failed = suppliers === "failed";
  const none = loaded && suppliers.length === 0;
  // As soon as it is there. Later would take the focus from a field that is typed in by then.
  // Without a form, what can be done instead gets it, as what had it has gone.
  useLayoutEffect(() => {
    if (failed) retryRef.current?.focus();
    else if (none) suppliersLinkRef.current?.focus();
    else if (loaded) supplierRef.current?.focus();
  }, [loaded, none, failed]);

  function refuse(field: Field, text: string): undefined {
    setError({ field, text: `Not saved. ${text}` });
    refs[field].current?.focus();
  }

  // The details as typed, or nothing when a field can't be saved.
  function read(list: Supplier[]): OrderDetails | undefined {
    const { supplierId, flammable } = typed;
    const safetyStock = inputToCount(typed.safetyStock);
    const canOrderPoint = inputToCount(typed.canOrderPoint);
    const targetLevel = inputToCount(typed.targetLevel);
    const packSize = inputToCount(typed.packSize);
    const packPriceCents = inputToCents(typed.price);
    const gelSystem = cleanName(typed.gelSystem);
    const number = "Enter a whole number from 0 to 100 000.";
    if (!list.some(({ id }) => id === supplierId)) {
      return refuse("supplierId", "Choose which supplier it comes from.");
    }
    if (safetyStock === null) return refuse("safetyStock", number);
    if (canOrderPoint === null) return refuse("canOrderPoint", number);
    if (targetLevel === null) return refuse("targetLevel", number);
    // Low is at or below the larger limit, so filled up to that it would still be low after every
    // order. Nothing is above the largest number a field takes, so that one will do.
    const least = Math.min(maxCount, Math.max(item.reorderPoint ?? 0, safetyStock) + 1);
    if (targetLevel < least) {
      return refuse(
        "targetLevel",
        `Fill up to ${formatCount(least)} or more, or an order could never end the low warning.`,
      );
    }
    if (packSize === null || packSize === 0) {
      return refuse("packSize", "Enter a whole number from 1 to 100 000.");
    }
    if (packPriceCents === null || packPriceCents > maxPackPriceCents) {
      return refuse("price", "Enter a price like 12,50, at most 100 000 €.");
    }
    if (Array.from(gelSystem).length > maxGelSystemLength) {
      return refuse("gelSystem", "Keep the gel system to 50 characters.");
    }
    // Such as an invisible one that came along with pasted text.
    if (/\p{C}/u.test(gelSystem)) {
      return refuse("gelSystem", "The gel system has a character that can’t be saved.");
    }
    return {
      supplierId,
      safetyStock,
      canOrderPoint,
      targetLevel,
      packSize,
      packPriceCents,
      gelSystem: gelSystem || null,
      flammable,
    };
  }

  // Sends the details, or "remove" to take them away.
  async function send(what: OrderDetails | "remove") {
    setError(null);
    setSaving(true);
    onSendingChange(true);
    await changesAnswered();
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    const result = await track(
      what === "remove" ? removeOrderDetails(item.id) : saveOrderDetails(item.id, what),
    );
    if (!formRef.current) return;
    // Why it was refused is found out first, with the form still locked.
    const list =
      result === "noSupplier" ? await fetchSuppliers(new AbortController().signal) : undefined;
    if (!formRef.current) return;
    setSaving(false);
    onSendingChange(false);
    if (result === "loggedOut" || list === "loggedOut") onLoginEnded();
    else if (result === "gone") onGone(item);
    else if (result === "ok") onSaved(what === "remove");
    else if (result === "failed") {
      setUnconfirmed(what);
      setDoubted(true);
      submitRef.current?.focus();
    } else {
      // The server has answered that it did not save it.
      setUnconfirmed(null);
      if (result === "noSupplier" && what !== "remove") refuseSupplier(what.supplierId, list);
      else {
        setError({
          text: "Not saved. Reload the page, as this item may have been changed elsewhere.",
        });
      }
    }
  }

  function refuseSupplier(supplierId: string, list?: Supplier[] | "failed") {
    // Without it, also when the list can't be loaded.
    const known = Array.isArray(list) ? list : Array.isArray(suppliers) ? suppliers : [];
    const left = known.filter(({ id }) => id !== supplierId);
    setSuppliers(left);
    setTyped((previous) => ({ ...previous, supplierId: "" }));
    refuse(
      "supplierId",
      `That supplier was removed elsewhere.${left.length > 0 ? " Choose another." : ""}`,
    );
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || typeof suppliers !== "object") return;
    const details = unconfirmed ?? read(suppliers);
    if (details) void send(details);
  }

  function retry() {
    setSuppliers("loading");
    setAttempt((previous) => previous + 1);
  }

  function handleRemove() {
    if (sending || !confirm(`Remove the order details of ${item.name}?`)) return;
    void send("remove");
  }

  const hintId = (key: string) => `${formId}-${key}-hint`;
  // Read-only, not disabled, so that a screen reader can still read the fields.
  const fieldClass = cn(inputClass, "read-only:border-dashed read-only:bg-secondary");
  // A field is described by its hint, and by what is wrong with it.
  const described = (key: Field) => ({
    "aria-invalid": error?.field === key,
    "aria-describedby": error?.field === key ? `${formId}-error ${hintId(key)}` : hintId(key),
  });
  const errorFor = (key: Field) =>
    error?.field === key && <ErrorMessage id={`${formId}-error`}>{error.text}</ErrorMessage>;
  const numberClass = cn(fieldClass, "text-right tabular-nums");
  const field = (key: Exclude<Field, "supplierId">) => ({
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: ChangeEvent<HTMLInputElement>) =>
      setTyped({ ...typed, [key]: event.target.value }),
    readOnly: locked,
    autoComplete: "off",
    ref: refs[key],
    ...described(key),
  });
  const hint = (key: string, text: string) => (
    <p id={hintId(key)} className="text-sm text-muted-foreground">
      {text}
    </p>
  );
  const numberField = (key: NumberField, label: string, text: string) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${formId}-${key}`}>
        {label} ({units[item.unit]})
      </Label>
      <Input {...field(key)} inputMode="numeric" className={numberClass} />
      {hint(key, text)}
      {errorFor(key)}
    </div>
  );

  if (suppliers === "loading") return <p role="status">Loading…</p>;
  if (suppliers === "failed") {
    return (
      <>
        <ErrorMessage>The suppliers can’t be shown right now.</ErrorMessage>
        <Button
          ref={retryRef}
          type="button"
          className="h-12 w-full shrink-0 rounded-xl text-base"
          onClick={retry}
        >
          Try again
        </Button>
      </>
    );
  }
  if (suppliers.length === 0) {
    return (
      <>
        {error && <ErrorMessage>{error.text}</ErrorMessage>}
        <p>Add the shop you order it from first.</p>
        <a
          ref={suppliersLinkRef}
          href="#suppliers"
          className="flex min-h-11 items-center justify-center rounded-xl px-3 py-2 text-center font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/80"
        >
          Go to Suppliers
        </a>
      </>
    );
  }

  return (
    <form
      ref={formRef}
      id={formId}
      aria-label={`Ordering ${item.name}`}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={handleSubmit}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-supplierId`}>Supplier</Label>
        <select
          ref={supplierRef}
          id={`${formId}-supplierId`}
          value={typed.supplierId}
          // Neither a select nor a checkbox can be read-only, so a change of a locked one is ignored.
          onChange={(event) => {
            if (!locked) setTyped({ ...typed, supplierId: event.target.value });
          }}
          aria-disabled={locked}
          {...described("supplierId")}
          className={cn(
            fieldClass,
            "w-full min-w-0 border border-input text-base aria-disabled:border-dashed aria-disabled:bg-secondary",
          )}
        >
          <option value="">Choose a supplier</option>
          {suppliers.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {hint("supplierId", "The shop you order it from.")}
        {errorFor("supplierId")}
      </div>
      {item.reorderPoint !== null && (
        <p className="rounded-xl bg-secondary px-[14px] py-3">
          “Warn me at” is {formatCount(item.reorderPoint)} {units[item.unit]}.
        </p>
      )}
      {numberField("safetyStock", "Keep at least", "What should be left when a delivery arrives.")}
      {numberField(
        "canOrderPoint",
        "Worth adding at",
        "At this or below, it may be added to an order you are placing anyway.",
      )}
      {numberField("targetLevel", "Fill up to", "How many you want to have after an order.")}
      {numberField("packSize", "In one pack", "How many come in one pack.")}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-price`}>
          Pack price
          {/* The sign in the field is not read out. */}
          <span className="sr-only"> in euros</span>
        </Label>
        <div className="relative">
          <Input {...field("price")} inputMode="decimal" className={cn(numberClass, "pr-9")} />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground"
          >
            €
          </span>
        </div>
        {hint("price", "What one pack costs, with VAT.")}
        {errorFor("price")}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-gelSystem`}>Gel system</Label>
        <Input {...field("gelSystem")} className={fieldClass} />
        {hint("gelSystem", "Leave empty if it fits every gel system.")}
        {errorFor("gelSystem")}
      </div>
      <div className="flex flex-col gap-2">
        <label className="flex min-h-14 cursor-pointer items-center gap-[12px] rounded-xl border border-input px-[12px] py-2.5 has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/80">
          <input
            type="checkbox"
            checked={typed.flammable}
            onChange={(event) => {
              if (!locked) setTyped({ ...typed, flammable: event.target.checked });
            }}
            aria-disabled={locked}
            aria-describedby={hintId("flammable")}
            className="size-[20px] shrink-0 accent-primary outline-none"
          />
          <span className="min-w-0 font-medium wrap-anywhere">Flammable</span>
        </label>
        {hint("flammable", "Tick it if the pack says that it can catch fire.")}
      </div>
      {error && !error.field && <ErrorMessage>{error.text}</ErrorMessage>}
      {unconfirmed && !saving && (
        <ErrorMessage>
          Could not confirm that this is {unconfirmed === "remove" ? "removed" : "saved"}. Try again
          before you change anything.
        </ErrorMessage>
      )}
      <Button
        ref={submitRef}
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {saving ? "Sending…" : unconfirmed ? "Try again" : "Save"}
      </Button>
      {item.orderDetails && !unconfirmed && (
        <Button
          type="button"
          variant="ghost"
          disabled={sending}
          focusableWhenDisabled
          className="h-auto min-h-11 w-full rounded-xl py-2 text-base whitespace-normal text-destructive aria-disabled:opacity-50"
          onClick={handleRemove}
        >
          Remove order details
        </Button>
      )}
    </form>
  );
}
