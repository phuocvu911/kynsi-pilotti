import { useRef, useState, type SubmitEvent } from "react";
import { recountItem, type Item, type ItemKind } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inputClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { formatCount, inputToCount, track } from "@/useCounts";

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
  const formRef = useRef<HTMLFormElement>(null);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const counted = items.flatMap(({ id }) => {
      const count = inputToCount(typed[id] ?? "");
      return count === null ? [] : [{ id, count }];
    });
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
                  aria-describedby={`recount-now-${id}`}
                  value={typed[id] ?? ""}
                  onChange={(event) => setTyped({ ...typed, [id]: event.target.value })}
                  inputMode="numeric"
                  autoComplete="off"
                  className={cn(inputClass, "ml-auto w-[7rem] max-w-full text-right tabular-nums")}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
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
