import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchItems, type Item, type ItemKind } from "@/api";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";
import { ScreenHeading } from "@/ScreenHeading";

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
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [items, setItems] = useState<Item[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchItems(controller.signal).then((result) => {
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

  const low = typeof items === "object" ? items.filter(isLow).length : 0;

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
            {items.length === 0 && (
              <p className={cardClass}>Add your first item to keep count of it here.</p>
            )}
            {groups.map(({ kind, title }) => {
              const list = items.filter((item) => item.kind === kind);
              return (
                list.length > 0 && (
                  <div key={kind} className={cardClass}>
                    <h2 id={`group-${kind}`} className="font-heading text-2xl font-semibold">
                      {title}
                    </h2>
                    <ul role="list" aria-labelledby={`group-${kind}`} className="-my-3 divide-y">
                      {list.map((item) => (
                        <ItemRow key={item.id} item={item} />
                      ))}
                    </ul>
                  </div>
                )
              );
            })}
          </>
        )}
      </section>
    </>
  );
}

function ItemRow({ item }: { item: Item }) {
  const low = isLow(item);
  return (
    <li className="flex flex-col gap-1 py-3">
      <h3 className="text-lg font-medium wrap-anywhere">{item.name}</h3>
      {low && (
        <p className="flex flex-wrap items-center gap-x-2 text-destructive">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          <span className="font-semibold">Low</span>{" "}
          <span className="text-sm text-muted-foreground">
            Warns at {formatCount(item.warnAt ?? 0)}
          </span>
        </p>
      )}
      <p className="text-right text-2xl font-semibold tabular-nums">
        <span className="sr-only">Count </span>
        {formatCount(item.count)}
      </p>
    </li>
  );
}
