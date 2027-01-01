import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { saveItem, type Item, type ItemKind, type ItemValues } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { changesAnswered, formatCount, inputToCount, notWhole, track } from "@/useCounts";

const maxNameLength = 100;

const kindOptions: { kind: ItemKind; label: string }[] = [
  { kind: "usedUp", label: "Used up, such as gel" },
  { kind: "lasts", label: "Lasts, such as scissors" },
];

type Field = "name" | "kind" | "count" | "reorderPoint";

// What would be lost by leaving the form: something typed, or a save that may or may not be done.
export type FormState = "typed" | "unconfirmed" | null;

// A new item, or the changes to one.
export function ItemForm({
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
  // The one that is changed, with the count on screen, or nothing for a new one.
  item?: Item;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onStateChange: (state: FormState) => void;
  onSaved: (item: Item) => void;
  // It has been removed elsewhere.
  onGone: (item: { id: string; name: string }) => void;
  onLoginEnded: () => void;
}) {
  // A new item keeps its id until it is saved, so that sending it again can't add it twice.
  const [id] = useState(() => item?.id ?? crypto.randomUUID());
  const [initial] = useState(() => ({
    name: item?.name ?? "",
    kind: item?.kind ?? "",
    // Below zero is a number that nobody can have counted.
    count: item && item.count >= 0 ? String(item.count) : "",
    reorderPoint: item?.reorderPoint == null ? "" : String(item.reorderPoint),
  }));
  const [typed, setTyped] = useState(initial);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    kind: useRef<HTMLInputElement>(null),
    count: useRef<HTMLInputElement>(null),
    reorderPoint: useRef<HTMLInputElement>(null),
  };
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  // What was sent and got no answer yet. Until there is one, only the same may be sent again.
  const [sent, setSent] = useState<ItemValues | null>(null);
  // The last try got none.
  const [unanswered, setUnanswered] = useState(false);
  // This form's own save is on its way, and not some other change.
  const [saving, setSaving] = useState(false);
  const locked = sent !== null;
  const changed = Object.entries(typed).some(([key, value]) => value !== initial[key as Field]);
  const state: FormState = locked ? "unconfirmed" : changed ? "typed" : null;

  useEffect(() => {
    onStateChange(state);
    return () => onStateChange(null);
  }, [state, onStateChange]);

  function refuse(field: Field, text: string): undefined {
    setError({ field, text });
    refs[field].current?.focus();
  }

  // The typed values, or nothing when one of them can't be saved.
  function read(): ItemValues | undefined {
    // Any whitespace becomes a plain space, the only kind the server takes.
    const name = typed.name.replaceAll(/\s/g, " ").trim();
    const { kind } = typed;
    const count = inputToCount(typed.count);
    const reorderPoint = kind === "usedUp" ? inputToCount(typed.reorderPoint) : null;
    if (name === "") return refuse("name", "Not saved. Write a name, such as Gel polish.");
    if (Array.from(name).length > maxNameLength) {
      return refuse("name", "Not saved. Keep the name to 100 characters.");
    }
    if (kind === "") return refuse("kind", "Not saved. Choose whether it is used up or lasts.");
    if (count === null) return refuse("count", notWhole);
    if (kind === "usedUp" && reorderPoint === null) return refuse("reorderPoint", notWhole);

    return { name, kind: kind as ItemKind, count, reorderPoint };
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const values = sent ?? read();
    if (!values) return;
    setSent(values);
    setUnanswered(false);
    setError(null);
    setSaving(true);
    onSendingChange(true);
    // So that an older count can't arrive after this. Not inside track, which would wait for itself.
    await changesAnswered();
    // The owner has left the screen meanwhile, which they were asked about.
    if (!formRef.current) return;
    const result = await track(saveItem(id, values));
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    setSaving(false);
    onSendingChange(false);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "gone") onGone({ id, name: item?.name ?? values.name });
    else if (typeof result === "object")
      onSaved({
        id,
        unit: item?.unit ?? "pieces",
        ...values,
        // The server clears them from what lasts.
        orderDetails: values.kind === "lasts" ? null : (item?.orderDetails ?? null),
        ...result,
      });
    else if (result === "failed") {
      setUnanswered(true);
      setError({
        text: "Could not confirm that this is saved. Try again before you change anything.",
      });
      submitRef.current?.focus();
    } else {
      // The server has answered that it did not save it.
      setSent(null);
      refuse(
        "name",
        result === "nameTaken"
          ? `Not saved. There is already an item called ${values.name}.`
          : "Not saved. The name has a character that can’t be saved.",
      );
    }
  }

  // Saving an item that lasts clears its order details.
  const losesDetails = typed.kind === "lasts" && item?.orderDetails != null;
  // The safety stock of the order details warns sooner when it is the larger one.
  const safetyStock = item?.orderDetails?.safetyStock ?? 0;
  const typedReorderPoint = inputToCount(typed.reorderPoint);
  const safetyIsHigher = typedReorderPoint !== null && safetyStock > typedReorderPoint;

  // A field is described by its hints, and by what is wrong with it.
  const described = (key: Field, ...hints: (string | false)[]) => ({
    "aria-invalid": error?.field === key,
    "aria-describedby":
      [...hints, error?.field === key && `${formId}-error`].filter(Boolean).join(" ") || undefined,
  });
  const field = (key: Exclude<Field, "kind">) => ({
    ref: refs[key],
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [key]: event.target.value }),
    readOnly: locked,
    autoComplete: "off",
    ...described(
      key,
      key === "reorderPoint" && `${formId}-reorderPoint-hint`,
      key === "reorderPoint" && safetyIsHigher && `${formId}-safety-hint`,
    ),
  });
  // The look of a locked costs form. Read-only, not disabled, so that a screen reader can still
  // read the fields.
  const fieldClass = cn(inputClass, "read-only:border-dashed read-only:bg-secondary");
  const numberClass = cn(fieldClass, "text-right tabular-nums");
  const errorFor = (key?: Field) =>
    error &&
    error.field === key && <ErrorMessage id={`${formId}-error`}>{error.text}</ErrorMessage>;

  return (
    <form
      ref={formRef}
      id={formId}
      aria-label={item ? `Change ${item.name}` : "New item"}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-name`}>Name</Label>
        <Input
          {...field("name")}
          autoCapitalize="sentences"
          enterKeyHint="next"
          className={fieldClass}
        />
        {errorFor("name")}
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Kind</legend>
        {kindOptions.map(({ kind, label }) => (
          <label
            key={kind}
            className="flex min-h-14 cursor-pointer items-center gap-[12px] rounded-xl border border-input px-[12px] py-2.5 has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/80 has-aria-disabled:cursor-default has-aria-disabled:border-dashed"
          >
            <input
              ref={kind === "usedUp" ? refs.kind : undefined}
              type="radio"
              name={`${formId}-kind`}
              value={kind}
              checked={typed.kind === kind}
              // A radio can't be read-only, so a change of a locked one is ignored.
              onChange={() => {
                if (!locked) setTyped({ ...typed, kind });
              }}
              aria-disabled={locked}
              {...described("kind", kind === "lasts" && losesDetails && `${formId}-lasts-hint`)}
              className="size-[20px] shrink-0 accent-primary outline-none"
            />
            <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
          </label>
        ))}
        {losesDetails && (
          <p id={`${formId}-lasts-hint`} className="text-sm text-muted-foreground">
            Saving removes its supplier and order details.
          </p>
        )}
        {errorFor("kind")}
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-count`}>Count</Label>
        <Input {...field("count")} inputMode="numeric" className={numberClass} />
        {errorFor("count")}
      </div>
      {typed.kind === "usedUp" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${formId}-reorderPoint`}>Warn me at</Label>
          <Input {...field("reorderPoint")} inputMode="numeric" className={numberClass} />
          <p id={`${formId}-reorderPoint-hint`} className="text-sm text-muted-foreground">
            It shows as low when this many or fewer are left.
          </p>
          {safetyIsHigher && (
            <p id={`${formId}-safety-hint`} className="text-sm text-muted-foreground">
              Its safety stock of {formatCount(safetyStock)} is higher, so it already shows as low
              at {formatCount(safetyStock)}.
            </p>
          )}
          {errorFor("reorderPoint")}
        </div>
      )}
      {errorFor()}
      <Button
        ref={submitRef}
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {saving ? "Sending…" : unanswered ? "Try again" : "Save item"}
      </Button>
    </form>
  );
}
