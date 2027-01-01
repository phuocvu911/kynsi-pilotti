import { Check, CircleAlert } from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { recountItem, type Item, type ItemKind } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import type { FormState } from "@/ItemForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { changesAnswered, formatCount, inputToCount, notWhole, track } from "@/useCounts";

const kindTitles: Record<ItemKind, string> = { usedUp: "Used up", lasts: "Lasts" };

const singular = { ml: "ml", pieces: "piece", bottles: "bottle" };

// What was sent for an item. The key goes with the number until they are answered.
interface Sent {
  id: string;
  // As it was when sent, as the list may no longer have it when the answer comes.
  item: Item;
  key: string;
  count: number;
  // Nothing until there is an answer.
  answer?: "saved" | "gone";
}

// An item that another phone or tab has removed.
export function RemovedNotice({ name }: { name: string }) {
  return <ErrorMessage>{name} was removed elsewhere, so nothing was saved for it.</ErrorMessage>;
}

// Several items counted in one go. What is left empty is not sent.
export function RecountForm({
  items,
  focusId,
  sending,
  onSendingChange,
  onStateChange,
  onSending,
  removed,
  onCounted,
  onGone,
  onDone,
  onLoginEnded,
}: {
  // With the counts on screen, used up first.
  items: Item[];
  // The one to count first, instead of the first in the list.
  focusId?: string;
  sending: boolean;
  onSendingChange: (sending: boolean) => void;
  onStateChange: (state: FormState) => void;
  // The items whose counts are on their way.
  onSending: (ids: string[]) => void;
  // The names of the items found to be removed elsewhere.
  removed: string[];
  onCounted: (id: string, count: number) => void;
  onGone: (item: { id: string; name: string }) => void;
  // Every count is answered: how many are saved, and whether an item was removed.
  onDone: (saved: number, someGone: boolean) => void;
  onLoginEnded: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  // The rows keep their places while the window is open, also when the list is loaded again.
  const [order] = useState(() => items.map(({ id }) => id));
  // Without an id it is about the whole form.
  const [error, setError] = useState<{ text: string; id?: string } | null>(null);
  // Until every one of these is answered, only the same may be sent again.
  const [sent, setSent] = useState<Sent[] | null>(null);
  // Until its count is answered, a row also stays for an item that the list no longer has.
  const rows = order.flatMap(
    (id) =>
      items.find((item) => item.id === id) ??
      sent?.find((one) => one.id === id && !one.answer)?.item ??
      [],
  );
  // The last try left some without an answer.
  const [unanswered, setUnanswered] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const locked = sent !== null;
  const hasTyped = rows.some(({ id }) => (typed[id] ?? "") !== "");
  const state: FormState = locked ? "unconfirmed" : hasTyped ? "typed" : null;

  // After the window has focused its first field.
  useEffect(() => {
    if (focusId) inputs.current.get(focusId)?.focus();
  }, [focusId]);

  useEffect(() => {
    onStateChange(state);
    return () => onStateChange(null);
  }, [state, onStateChange]);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  // What was typed, or nothing when there is none or one of them can't be saved.
  function read() {
    const filled = rows.filter(({ id }) => (typed[id] ?? "").trim() !== "");
    const wrong = filled.find(({ id }) => inputToCount(typed[id]!) === null);
    if (wrong) {
      setError({ id: wrong.id, text: notWhole });
      inputs.current.get(wrong.id)?.focus();
    } else if (filled.length === 0) {
      setError({ text: "Nothing to save. Type a count first." });
      inputs.current.get(rows[0]?.id ?? "")?.focus();
    } else {
      setError(null);
      return filled.map((item) => ({ id: item.id, item, count: inputToCount(typed[item.id]!)! }));
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const batch: Sent[] | undefined =
      sent ?? read()?.map((count) => ({ ...count, key: crypto.randomUUID() }));
    if (!batch) return;
    const rest = batch.filter(({ answer }) => !answer);
    setSent(batch);
    setUnanswered(false);
    onSendingChange(true);
    onSending(rest.map(({ id }) => id));
    // So that a tapped count can't arrive after these. Not inside track, which would wait for itself.
    await changesAnswered();
    // The owner has left the screen meanwhile, which they were asked about.
    if (!formRef.current) return;
    const results = await Promise.all(
      rest.map(async ({ id, item, key, count }) => ({
        id,
        item,
        count,
        result: await track(recountItem(id, key, count)),
      })),
    );
    // The owner has left the screen meanwhile.
    if (!formRef.current) return;
    onSendingChange(false);
    const answers = new Map<string, Sent["answer"]>();
    for (const { id, item, count, result } of results) {
      if (result === "ok") {
        answers.set(id, "saved");
        onCounted(id, count);
      } else if (result === "gone") {
        answers.set(id, "gone");
        onGone(item);
      }
    }
    const next = batch.map((one) => ({ ...one, answer: one.answer ?? answers.get(one.id) }));
    setSent(next);
    if (results.some(({ result }) => result === "loggedOut")) onLoginEnded();
    else if (next.every(({ answer }) => answer)) {
      onDone(
        next.filter(({ answer }) => answer === "saved").length,
        next.some(({ answer }) => answer === "gone"),
      );
    } else {
      setUnanswered(true);
      submitRef.current?.focus();
    }
  }

  // Said at an item once it is known what became of its count.
  function status(id: string) {
    const one = sent?.find((other) => other.id === id);
    if (one?.answer === "saved") return "saved";
    return one && unanswered ? "notSaved" : undefined;
  }

  const groups = (Object.keys(kindTitles) as ItemKind[])
    .map((kind) => ({ kind, list: rows.filter((item) => item.kind === kind) }))
    .filter(({ list }) => list.length > 0);

  return (
    <form
      ref={formRef}
      aria-label="Recount"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(event)}
    >
      {removed.map((name) => (
        <RemovedNotice key={name} name={name} />
      ))}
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
                    status(id) && `recount-status-${id}`,
                    // The error about the whole form is read at the first field, which has the focus.
                    error && (error.id ?? rows[0]?.id) === id && "recount-error",
                  )}
                  value={typed[id] ?? ""}
                  onChange={(event) => setTyped({ ...typed, [id]: event.target.value })}
                  inputMode="numeric"
                  autoComplete="off"
                  readOnly={locked}
                  className={cn(
                    inputClass,
                    "ml-auto w-[7rem] max-w-full text-right tabular-nums read-only:border-dashed read-only:bg-secondary",
                  )}
                />
                {status(id) === "saved" && (
                  <p
                    id={`recount-status-${id}`}
                    className="flex basis-full items-center justify-end gap-1.5 font-medium"
                  >
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                    Saved
                  </p>
                )}
                {status(id) === "notSaved" && (
                  <p
                    id={`recount-status-${id}`}
                    className="flex basis-full items-center justify-end gap-1.5 font-medium text-destructive"
                  >
                    <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                    Not saved
                  </p>
                )}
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
      {unanswered && (
        <ErrorMessage>Could not confirm that everything is saved. Try again.</ErrorMessage>
      )}
      <Button
        ref={submitRef}
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full shrink-0 rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Sending…" : unanswered ? "Try again" : "Save counts"}
      </Button>
    </form>
  );
}
