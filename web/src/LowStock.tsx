import { ChevronRight, CircleAlert } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fetchItems, fetchSuppliers, type Item, type ItemUnit, type Supplier } from "@/api";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/ErrorMessage";
import { arrives } from "@/lib/arrives";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { ScreenHeading } from "@/ScreenHeading";
import { formatCount, isLow, readyToLoad } from "@/useCounts";

interface Loaded {
  low: Item[];
  // None when they could not be loaded.
  suppliers: Supplier[];
  suppliersFailed: boolean;
}

// What is running low, by the shop it is ordered from. Only for looking.
export function LowStock({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    // Not before a count on its way is answered, or what it makes low could be missing.
    void readyToLoad()
      .then(() =>
        Promise.all([fetchItems(controller.signal), fetchSuppliers(controller.signal)] as const),
      )
      .then(([items, suppliers]) => {
        if (controller.signal.aborted) return;
        if (items === "loggedOut" || suppliers === "loggedOut") return onLoginEnded();
        if (items === "failed") return setLoaded("failed");
        const suppliersFailed = suppliers === "failed";
        setLoaded({
          low: items.filter(isLow),
          suppliers: suppliersFailed ? [] : suppliers,
          suppliersFailed,
        });
      });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // An old list is not kept on the screen meanwhile.
  function load() {
    setLoaded("loading");
    setAttempt((previous) => previous + 1);
    // What had the focus goes away.
    sectionRef.current?.focus();
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Low stock</ScreenHeading>
      <section
        ref={sectionRef}
        aria-label="Low stock"
        tabIndex={-1}
        className="flex flex-col gap-5 outline-none"
      >
        {loaded === "loading" && (
          <p role="status" className={cn(cardClass, "lg:max-w-xl")}>
            Loading…
          </p>
        )}
        {loaded === "failed" && (
          <div className={cn(cardClass, "lg:max-w-xl")}>
            <p role="alert">
              What is running low can’t be shown right now. Check your connection, or try again in a
              moment.
            </p>
            <TryAgain onClick={load} />
          </div>
        )}
        {typeof loaded === "object" && <Groups {...loaded} onRetry={load} />}
      </section>
    </>
  );
}

function TryAgain({ onClick }: { onClick: () => void }) {
  return (
    <Button className="h-12 w-full rounded-xl text-base" onClick={onClick}>
      Try again
    </Button>
  );
}

function Groups({ low, suppliers, suppliersFailed, onRetry }: Loaded & { onRetry: () => void }) {
  if (low.length === 0) {
    return <p className={cn(cardClass, "lg:max-w-xl")}>Nothing is running low.</p>;
  }
  // In the order of the suppliers screen, and the items in the order of the API.
  const groups = suppliers
    .map((supplier) => ({
      ...supplier,
      items: low.filter((item) => item.orderDetails?.supplierId === supplier.id),
    }))
    .filter(({ items }) => items.length > 0);
  // Its shop has no name here: the suppliers failed, or it was added after they were loaded.
  const unnamed = suppliersFailed
    ? low
    : low.filter(
        ({ orderDetails }) =>
          orderDetails && !suppliers.some(({ id }) => id === orderDetails.supplierId),
      );
  const without = suppliersFailed ? [] : low.filter((item) => !item.orderDetails);
  const cards = groups.length + Math.min(unnamed.length, 1) + Math.min(without.length, 1);
  return (
    <>
      {unnamed.length > 0 && (
        <div className="flex flex-col gap-3 lg:max-w-xl">
          <ErrorMessage>
            The suppliers can’t be shown right now, so these are not listed by shop.
          </ErrorMessage>
          <TryAgain onClick={onRetry} />
        </div>
      )}
      <div
        className={cn(
          "flex flex-col gap-5",
          // Groups sit side by side where there is room.
          cards > 1 ? "xl:grid xl:grid-cols-2 xl:items-start" : "lg:max-w-xl",
        )}
      >
        {groups.map(({ id, name, leadTimeDays, items }) => (
          <Group key={id} id={id} title={name} line={arrives(leadTimeDays)} items={items} />
        ))}
        {unnamed.length > 0 && <Group id="unnamed" title="Running low" items={unnamed} />}
        {without.length > 0 && (
          <Group
            id="none"
            title="No supplier yet"
            line="Choose a supplier for these on Inventory."
            items={without}
          >
            <a
              href="#inventory"
              className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-input bg-card px-4 py-2 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/80"
            >
              Open Inventory
              <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
            </a>
          </Group>
        )}
      </div>
    </>
  );
}

function Group({
  id,
  title,
  line,
  items,
  children,
}: {
  id: string;
  title: string;
  line?: string;
  items: Item[];
  // What comes after the list.
  children?: ReactNode;
}) {
  const titleId = `group-${id}`;
  return (
    <section aria-labelledby={titleId} className={cardClass}>
      <div>
        <h2 id={titleId} className="font-heading text-2xl font-semibold wrap-anywhere">
          {title}
        </h2>
        {line && <p className="text-muted-foreground">{line}</p>}
      </div>
      <ul role="list" aria-labelledby={titleId} className="-my-3 divide-y">
        {items.map((item) => (
          <Row key={item.id} item={item} />
        ))}
      </ul>
      {children}
    </section>
  );
}

const oneOf: Record<ItemUnit, string> = { ml: "ml", pieces: "piece", bottles: "bottle" };

function left(count: number, unit: ItemUnit): string {
  if (count === 0) return "None left";
  return `${formatCount(count)} ${count === 1 ? oneOf[unit] : unit} left`;
}

function Row({ item: { name, count, unit, alertPoint } }: { item: Item }) {
  return (
    <li className="flex flex-col gap-1 py-3">
      <h3 className="text-lg font-medium wrap-anywhere">{name}</h3>
      {count < 0 ? (
        // On hand is wrong, so no amount is said to be left.
        <p className="flex items-center gap-1.5 font-medium text-destructive">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          Recount needed
        </p>
      ) : (
        <p className="font-semibold">{left(count, unit)}</p>
      )}
      <p className="text-sm text-muted-foreground">Warns at {formatCount(alertPoint ?? 0)}</p>
    </li>
  );
}
