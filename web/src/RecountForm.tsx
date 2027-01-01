import { useRef, useState, type SubmitEvent } from "react";
import { recountItem, type Item, type ItemKind } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { formatCount, inputToCount, notWhole, track } from "@/useCounts";

const kindTitles: Record<ItemKind, string> = { usedUp: "Used up", lasts: "Lasts" };

const singular = { ml: "ml", pieces: "piece", bottles: "bottle" };

// Several items counted in one go. What is left empty is not sent.
export function RecountForm({
  items,
  sending,
  onSendingChange,
  onCounted,
  onDone,
  onLoginEnded,
}: {
  // With the counts on screen, used up first.
  items: Item[];
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onCounted: (id: string, count: number) => void;
  // Every count is saved.
  onDone: (saved: number) => void;
  onLoginEnded: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  // Without an id it is about the whole form.
  const [error, setError] = useState<{ text: string; id?: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  // What was typed, or nothing when there is none or one of them can't be saved.
  function read() {
    const filled = items.filter(({ id }) => (typed[id] ?? "").trim() !== "");
    const wrong = filled.find(({ id }) => inputToCount(typed[id]!) === null);
    if (wrong) {
      setError({ id: wrong.id, text: notWhole });
      inputs.current.get(wrong.id)?.focus();
    } else if (filled.length === 0) {
      setError({ text: "Nothing to save. Type a count first." });
      inputs.current.get(items[0]!.id)?.focus();
    } else {
      setError(null);
      return filled.map(({ id }) => ({ id, count: inputToCount(typed[id]!)! }));
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const counted = read();
    if (!counted) return;
    onSendingChange(true);
    const results = await Promise.all(
      counted.map(async ({ id, count }) => ({
        id,
        count,
        result: await track(recountItem(id, crypto.randomUUID(), count)),
      })),
    );
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    onSendingChange(false);
    for (const { id, count, result } of results) if (result === "ok") onCounted(id, count);
    if (results.some(({ result }) => result === "loggedOut")) onLoginEnded();
    else onDone(results.length);
  }

  const groups = (Object.keys(kindTitles) as ItemKind[])
    .map((kind) => ({ kind, list: items.filter((item) => item.kind === kind) }))
    .filter(({ list }) => list.length > 0);

  return (
    <form
      ref={formRef}
      aria-label="Recount"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <p className="text-muted-foreground">
        Type what you count. What you leave empty stays as it is.
      </p>
      {groups.map(({ kind, list }) => (
        <div key={kind} className="flex flex-col">
          <h3 className="font-heading text-lg font-semibold">{kindTitles[kind]}</h3>
          <ul role="list" className="divide-y">
            {list.map(({ id, name, count, unit }) => (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-1 py-3"
              >
                <div className="min-w-0 flex-1 basis-[9rem]">
                  <Label htmlFor={`recount-count-${id}`} className="text-base wrap-anywhere">
                    {name}
                  </Label>
                  <p id={`recount-now-${id}`} className="text-sm text-muted-foreground">
                    Now {formatCount(count)} {Math.abs(count) === 1 ? singular[unit] : unit}
                  </p>
                </div>
                <Input
                  id={`recount-count-${id}`}
                  ref={(input) => {
                    if (input) inputs.current.set(id, input);
                    else inputs.current.delete(id);
                  }}
                  aria-invalid={error?.id === id}
                  aria-describedby={cn(
                    `recount-now-${id}`,
                    // The error about the whole form is read at the first field, which has the focus.
                    error && (error.id ?? items[0]!.id) === id && "recount-error",
                  )}
                  value={typed[id] ?? ""}
                  onChange={(event) => setTyped({ ...typed, [id]: event.target.value })}
                  inputMode="numeric"
                  autoComplete="off"
                  className={cn(inputClass, "ml-auto w-[7rem] max-w-full text-right tabular-nums")}
                />
                {error?.id === id && (
                  <div className="basis-full">
                    <ErrorMessage id="recount-error">{error.text}</ErrorMessage>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {error && !error.id && <ErrorMessage id="recount-error">{error.text}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full shrink-0 rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Sending…" : "Save counts"}
      </Button>
    </form>
  );
}
