import { ChevronRight, CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { fetchItems, fetchSuppliers, type Item, type ItemUnit, type Supplier } from "@/api";
import { arrives } from "@/lib/arrives";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { ScreenHeading } from "@/ScreenHeading";
import { formatCount, isLow, readyToLoad } from "@/useCounts";

interface Loaded {
  low: Item[];
  suppliers: Supplier[];
}

// What is running low, by the shop it is ordered from. Only for looking.
export function LowStock({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | "loading">("loading");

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
        if (items === "failed" || suppliers === "failed") return;
        setLoaded({ low: items.filter(isLow), suppliers });
      });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Low stock</ScreenHeading>
      <section aria-label="Low stock" className="flex flex-col gap-5">
        {loaded === "loading" ? (
          <p role="status" className={cn(cardClass, "lg:max-w-xl")}>
            Loading…
          </p>
        ) : (
          <Groups {...loaded} />
        )}
      </section>
    </>
  );
}

function Groups({ low, suppliers }: Loaded) {
  // In the order of the suppliers screen, and the items in the order of the API.
  const groups = suppliers
    .map((supplier) => ({
      ...supplier,
      items: low.filter((item) => item.orderDetails?.supplierId === supplier.id),
    }))
    .filter(({ items }) => items.length > 0);
  const without = low.filter((item) => !item.orderDetails);
  if (low.length === 0) {
    return <p className={cn(cardClass, "lg:max-w-xl")}>Nothing is running low.</p>;
  }
  return (
    <div
      className={cn(
        "flex flex-col gap-5",
        // Groups sit side by side where there is room.
        groups.length + Math.min(without.length, 1) > 1
          ? "xl:grid xl:grid-cols-2 xl:items-start"
          : "lg:max-w-xl",
      )}
    >
      {groups.map(({ id, name, leadTimeDays, items }) => (
        <Group key={id} id={id} title={name} line={arrives(leadTimeDays)} items={items} />
      ))}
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
  line: string;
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
        <p className="text-muted-foreground">{line}</p>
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
