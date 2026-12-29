import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { saveItem, type Item, type ItemKind } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { maxCount, track } from "@/useCounts";

const maxNameLength = 100;

const kindOptions: { kind: ItemKind; label: string }[] = [
  { kind: "usedUp", label: "Used up, such as gel" },
  { kind: "lasts", label: "Lasts, such as scissors" },
];

const notWhole = "Not saved. Enter a whole number from 0 to 100 000.";

type Field = "name" | "kind" | "count" | "warnAt";

// Reads 1310 or 1 310. Anything else is null, such as 1,5.
function inputToCount(text: string): number | null {
  const digits = text.replaceAll(/\s/g, "");
  return /^\d+$/.test(digits) && Number(digits) <= maxCount ? Number(digits) : null;
}

// A new item, or the changes to one.
export function ItemForm({
  formId,
  item,
  sending,
  onSendingChange,
  onUnsavedChange,
  onSaved,
  onLoginEnded,
}: {
  formId: string;
  // The one that is changed, with the count on screen, or nothing for a new one.
  item?: Item;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onUnsavedChange: (unsaved: boolean) => void;
  onSaved: (item: Item) => void;
  onLoginEnded: () => void;
}) {
  // A new item keeps its id until it is saved, so that sending it again can't add it twice.
  const [id] = useState(() => item?.id ?? crypto.randomUUID());
  const [initial] = useState(() => ({
    name: item?.name ?? "",
    kind: item?.kind ?? "",
    count: item ? String(item.count) : "",
    warnAt: item?.warnAt == null ? "" : String(item.warnAt),
  }));
  const [typed, setTyped] = useState(initial);
  const [error, setError] = useState<{ text: string; field?: Field } | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    kind: useRef<HTMLInputElement>(null),
    count: useRef<HTMLInputElement>(null),
    warnAt: useRef<HTMLInputElement>(null),
  };
  const formRef = useRef<HTMLFormElement>(null);
  const unsaved =
    sending || Object.entries(typed).some(([key, value]) => value !== initial[key as Field]);

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  function refuse(field: Field, text: string) {
    setError({ field, text });
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    // Any whitespace becomes a plain space, the only kind the server takes.
    const name = typed.name.replaceAll(/\s/g, " ").trim();
    const { kind } = typed;
    const count = inputToCount(typed.count);
    const warnAt = kind === "usedUp" ? inputToCount(typed.warnAt) : null;
    if (name === "") return refuse("name", "Not saved. Write a name, such as Gel polish.");
    if (Array.from(name).length > maxNameLength) {
      return refuse("name", "Not saved. Keep the name to 100 characters.");
    }
    if (kind === "") return refuse("kind", "Not saved. Choose whether it is used up or lasts.");
    if (count === null) return refuse("count", notWhole);
    if (kind === "usedUp" && warnAt === null) return refuse("warnAt", notWhole);

    const values = { name, kind: kind as ItemKind, count, warnAt };
    setError(null);
    onSendingChange(true);
    const result = await track(saveItem(id, values));
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    onSendingChange(false);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "ok") onSaved({ id, ...values });
    else if (result === "nameTaken") {
      refuse("name", `Not saved. There is already an item called ${name}.`);
    } else if (result === "invalid") {
      refuse("name", "Not saved. The name has a character that can’t be saved.");
    } else {
      setError({
        text: "Could not confirm that this is saved. Check your connection, then save again.",
      });
    }
  }

  const described = (key: Field) => ({
    "aria-invalid": error?.field === key,
    "aria-describedby": error?.field === key ? `${formId}-error` : undefined,
  });
  const field = (key: Exclude<Field, "kind">) => ({
    ref: refs[key],
    id: `${formId}-${key}`,
    value: typed[key],
    onChange: (event: { target: { value: string } }) =>
      setTyped({ ...typed, [key]: event.target.value }),
    readOnly: sending,
    autoComplete: "off",
    ...described(key),
  });
  const numberClass = cn(inputClass, "text-right tabular-nums");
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
          className={inputClass}
        />
        {errorFor("name")}
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2" disabled={sending}>
        <legend className="mb-2 text-sm font-medium">Kind</legend>
        {kindOptions.map(({ kind, label }) => (
          <label
            key={kind}
            className="flex min-h-14 cursor-pointer items-center gap-3.5 rounded-xl border border-input px-3.5 py-2.5 has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/80"
          >
            <input
              ref={kind === "usedUp" ? refs.kind : undefined}
              type="radio"
              name={`${formId}-kind`}
              value={kind}
              checked={typed.kind === kind}
              onChange={() => setTyped({ ...typed, kind })}
              {...described("kind")}
              className="size-5 shrink-0 accent-primary outline-none"
            />
            <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
          </label>
        ))}
        {errorFor("kind")}
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${formId}-count`}>Count</Label>
        <Input {...field("count")} inputMode="numeric" className={numberClass} />
        {errorFor("count")}
      </div>
      {typed.kind === "usedUp" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${formId}-warnAt`}>Warn me at</Label>
          <Input {...field("warnAt")} inputMode="numeric" className={numberClass} />
          <p className="text-sm text-muted-foreground">
            It shows as low when this many or fewer are left.
          </p>
          {errorFor("warnAt")}
        </div>
      )}
      {errorFor()}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Sending…" : "Save item"}
      </Button>
    </form>
  );
}
