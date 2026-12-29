import { CircleAlert, Minus, Plus, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchItems, type Item, type ItemKind } from "@/api";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";
import { ScreenHeading } from "@/ScreenHeading";
import { changesAnswered, maxCount, useCounts, type CountState } from "@/useCounts";

const groups: { kind: ItemKind; title: string }[] = [
  { kind: "usedUp", title: "Used up" },
  { kind: "lasts", title: "Lasts" },
];

const isLow = ({ kind, count, warnAt }: Item) =>
  kind === "usedUp" && warnAt !== null && count <= warnAt;

const counts = new Intl.NumberFormat("fi-FI");
const formatCount = (count: number) => counts.format(count);

export function Inventory({
  focusOnOpen,
  onUnsavedChange,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onUnsavedChange: (unsaved: boolean | string) => void;
  onLoginEnded: () => void;
}) {
  const [items, setItems] = useState<Item[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  // For screen readers, which are not told about the numbers themselves.
  const [announcement, setAnnouncement] = useState("");
  // The items whose "Try again" was pressed.
  const retried = useRef(new Set<string>());

  const { counts, change, sendNow } = useCounts({
    onSaved: ({ id, name }, count) => {
      setItems((previous) =>
        typeof previous === "object"
          ? previous.map((item) => (item.id === id ? { ...item, count } : item))
          : previous,
      );
      if (retried.current.delete(id)) setAnnouncement(`${name} is saved`);
    },
    onFailed: ({ name }) => setAnnouncement(`${name} is not saved`),
    onLoginEnded,
  });
  const unconfirmed = counts.size > 0;

  useEffect(() => {
    onUnsavedChange(unconfirmed && "A count is not saved yet. Leave anyway?");
    return () => onUnsavedChange(false);
  }, [unconfirmed, onUnsavedChange]);

  useEffect(() => {
    const controller = new AbortController();
    void changesAnswered()
      .then(() => fetchItems(controller.signal))
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result === "loggedOut") onLoginEnded();
        else setItems(result);
      });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function retry() {
    setItems("loading");
    setAttempt((previous) => previous + 1);
    // The button goes away.
    sectionRef.current?.focus();
  }

  // With the counts as they are on screen.
  const shown =
    typeof items === "object"
      ? items.map((item) => ({ ...item, count: counts.get(item.id)?.count ?? item.count }))
      : [];
  const low = shown.filter(isLow).length;

  function handleStep(item: Item, step: 1 | -1) {
    const next = { ...item, count: item.count + step };
    change(item, step);
    const lowNote = isLow(next) ? ", low" : isLow(item) ? ", no longer low" : "";
    setAnnouncement(`${item.name}: ${formatCount(next.count)}${lowNote}`);
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Inventory</ScreenHeading>
      <section
        ref={sectionRef}
        aria-label="Inventory"
        tabIndex={-1}
        className="flex flex-col gap-5 outline-none"
      >
        {items === "loading" && (
          <p role="status" className={cardClass}>
            Loading…
          </p>
        )}
        {items === "failed" && (
          <div className={cardClass}>
            <p role="alert">
              The inventory can’t be shown right now. Check your connection, or try again in a
              moment.
            </p>
            <Button className="h-12 w-full rounded-xl text-base" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {typeof items === "object" && (
          <>
            {low > 0 && (
              <p className="flex gap-2.5 font-medium">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {low === 1 ? "1 thing is running low" : `${low} things are running low`}
              </p>
            )}
            {shown.length === 0 && (
              <p className={cardClass}>Add your first item to keep count of it here.</p>
            )}
            {groups.map(({ kind, title }) => {
              const list = shown.filter((item) => item.kind === kind);
              return (
                list.length > 0 && (
                  <div key={kind} className={cardClass}>
                    <h2 id={`group-${kind}`} className="font-heading text-2xl font-semibold">
                      {title}
                    </h2>
                    <ul role="list" aria-labelledby={`group-${kind}`} className="-my-3 divide-y">
                      {list.map((item) => (
                        <ItemRow
                          key={item.id}
                          item={item}
                          state={counts.get(item.id)}
                          onStep={(step) => handleStep(item, step)}
                          onRetry={() => {
                            retried.current.add(item.id);
                            sendNow(item.id);
                          }}
                        />
                      ))}
                    </ul>
                  </div>
                )
              );
            })}
          </>
        )}
        <p role="status" data-testid="announcement" className="sr-only">
          {announcement}
        </p>
      </section>
    </>
  );
}

const stepClass = "size-[48px] shrink-0 rounded-xl border-input bg-card aria-disabled:opacity-50";

function ItemRow({
  item,
  state,
  onStep,
  onRetry,
}: {
  item: Item;
  // Set while its count is not confirmed.
  state?: CountState;
  onStep: (step: 1 | -1) => void;
  onRetry: () => void;
}) {
  const low = isLow(item);
  const nameRef = useRef<HTMLHeadingElement>(null);
  return (
    <li className="flex flex-col gap-1 py-3">
      <h3 ref={nameRef} tabIndex={-1} className="text-lg font-medium wrap-anywhere outline-none">
        {item.name}
      </h3>
      {low && (
        <p className="flex flex-wrap items-center gap-x-2 text-destructive">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          <span className="font-semibold">Low</span>{" "}
          <span className="text-sm text-muted-foreground">
            Warns at {formatCount(item.warnAt ?? 0)}
          </span>
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button
          variant="outline"
          aria-label={`One less ${item.name}`}
          disabled={item.count <= 0}
          focusableWhenDisabled
          className={stepClass}
          onClick={() => onStep(-1)}
        >
          <Minus aria-hidden="true" className="size-5" />
        </Button>
        <p className="min-w-12 text-center text-[length:min(1.5rem,7.5vw)] font-semibold whitespace-nowrap tabular-nums">
          <span className="sr-only">Count </span>
          <span data-testid="count">{formatCount(item.count)}</span>
        </p>
        <Button
          variant="outline"
          aria-label={`One more ${item.name}`}
          disabled={item.count >= maxCount}
          focusableWhenDisabled
          className={stepClass}
          onClick={() => onStep(1)}
        >
          <Plus aria-hidden="true" className="size-5" />
        </Button>
      </div>
      {state && !state.failed && <p className="text-right text-sm">Saving…</p>}
      {state?.failed && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <p className="flex items-center gap-1.5 font-medium text-destructive">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            Not saved
          </p>
          <Button
            variant="outline"
            aria-label={`Try again to save ${item.name}`}
            className="h-11 rounded-xl border-input bg-card px-4 text-base"
            onClick={() => {
              // The button goes away.
              nameRef.current?.focus();
              onRetry();
            }}
          >
            Try again
          </Button>
        </div>
      )}
    </li>
  );
}
