import {
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Minus,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchItems, fetchSuppliers, removeItem, type Item, type ItemKind } from "@/api";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/ErrorMessage";
import { FormDialog } from "@/FormDialog";
import { ItemForm, type FormState } from "@/ItemForm";
import { OrderDetailsForm } from "@/OrderDetailsForm";
import { RecountForm, RemovedNotice } from "@/RecountForm";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { SavedPopup, type Saved } from "@/SavedPopup";
import { ScreenHeading } from "@/ScreenHeading";
import {
  formatCount,
  isLow,
  maxCount,
  readyToLoad,
  sendAfterChanges,
  useCounts,
  type CountState,
} from "@/useCounts";

const groups: { kind: ItemKind; title: string }[] = [
  { kind: "usedUp", title: "Used up" },
  { kind: "lasts", title: "Lasts" },
];

export function Inventory({
  focusOnOpen,
  confirmLeaving,
  onUnsavedChange,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean, question?: string) => void;
  onLoginEnded: () => void;
}) {
  const [items, setItems] = useState<Item[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  // The suppliers' names by id, for the rows that have one.
  const [supplierNames, setSupplierNames] = useState<ReadonlyMap<string, string>>(new Map());
  const sectionRef = useRef<HTMLElement>(null);
  // For screen readers, which are not told about the numbers themselves.
  const [announcement, setAnnouncement] = useState("");
  // The item whose row opened the recount window.
  const [recountAt, setRecountAt] = useState<string>();
  // The items whose counts the recount window has sent.
  const recounting = useRef<string[]>([]);
  // The items found to be removed elsewhere, until the owner does something else.
  const [gone, setGone] = useState<{ id: string; name: string }[]>([]);
  // The items whose "Try again" was pressed.
  const retried = useRef(new Set<string>());

  // One form at a time, so that only one can hold something unsaved.
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  // The items whose removal got no answer.
  const [notRemoved, setNotRemoved] = useState<ReadonlySet<string>>(new Set());
  // What the pop-up says about the last thing done to an item.
  const [done, setDone] = useState<Saved | null>(null);
  // Where the focus goes after the next render. A new object each time.
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  // Where the focus goes when the list has been loaded again.
  const focusAfterLoad = useRef<string | null>(null);

  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);

  const { counts, change, sendNow, sendWaiting, refresh, forget } = useCounts({
    onSaved: ({ id, name }, count, alertPoint) => {
      setItems((previous) =>
        typeof previous === "object"
          ? previous.map((item) => (item.id === id ? { ...item, count, alertPoint } : item))
          : previous,
      );
      if (retried.current.delete(id)) setAnnouncement(`${name} is saved`);
    },
    onFailed: ({ name }) => setAnnouncement(`${name} is not saved`),
    onGone: handleGone,
    onLoginEnded,
  });
  const unconfirmed = counts.size > 0;

  // Nothing means the usual question, about something typed.
  let question: string | undefined;
  if (formState === "unconfirmed") {
    question =
      openForm === "recount"
        ? "Some counts may or may not be saved. Leave anyway?"
        : openForm?.startsWith(orderForm(""))
          ? "These order details may or may not be saved. Leave anyway?"
          : "This item may or may not be saved. Leave anyway?";
  } else if (!formState && unconfirmed) question = "A count is not saved yet. Leave anyway?";
  const unsaved = formState !== null || unconfirmed;

  useEffect(() => {
    onUnsavedChange(unsaved, question);
    return () => onUnsavedChange(false);
  }, [unsaved, question, onUnsavedChange]);

  useEffect(() => {
    const controller = new AbortController();
    // What had the focus has gone, also when it was a window that has closed since load().
    if (focusAfterLoad.current) sectionRef.current?.focus();
    const { signal } = controller;
    void readyToLoad().then(() => {
      // Not waited for, as the list can be used without the names. Without them the rows still open.
      void fetchSuppliers(signal).then((suppliers) => {
        if (signal.aborted) return;
        if (suppliers === "loggedOut") return onLoginEnded();
        if (suppliers !== "failed") {
          setSupplierNames(new Map(suppliers.map(({ id, name }) => [id, name])));
        }
      });
      void fetchItems(signal).then((result) => {
        if (signal.aborted) return;
        if (result === "loggedOut") return onLoginEnded();
        setItems(result);
        if (result === "failed") return;
        refresh(result);
        const id = focusAfterLoad.current;
        focusAfterLoad.current = null;
        if (id) setFocus({ id });
      });
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function load() {
    // So that the list is loaded after they are saved.
    sendWaiting();
    setItems("loading");
    setAttempt((previous) => previous + 1);
    // What had the focus goes away.
    sectionRef.current?.focus();
  }

  // With the counts as they are on screen.
  const shown =
    typeof items === "object"
      ? items.map((item) => ({ ...item, count: counts.get(item.id)?.count ?? item.count }))
      : [];
  const low = shown.filter(isLow).length;
  const changing = shown.find((item) => item.id === openForm);
  const ordering = shown.find((item) => orderForm(item.id) === openForm);

  function toggle(form: string) {
    if (sending) return;
    // A count on its way stays on the screen, so only the form is asked about.
    if (formState && !confirmLeaving()) return;
    setDone(null);
    // Said in the window, or before it opened.
    if (openForm !== form) setGone([]);
    // No tap still waits behind the form, to be sent after what the form saves.
    sendWaiting();
    setOpenForm((previous) => (previous === form ? null : form));
    // The list may not show what the server has. Counting on from it could undo the save.
    if (formState === "unconfirmed" && openForm) {
      if (openForm === "recount") recounting.current.forEach(forget);
      // Order details don't hold a count, so a tapped one is kept.
      else if (!openForm.startsWith(orderForm(""))) forget(openForm);
      focusAfterLoad.current =
        form === "new"
          ? "add-item"
          : form === "recount" || form.startsWith(orderForm(""))
            ? form
            : `change-${form}`;
      load();
    }
  }

  function openRecount(at?: string) {
    setRecountAt(at);
    toggle("recount");
  }

  // Takes an item that another phone or tab removed off the list, with what was not saved for it.
  // The list is not loaded again: an answer to that could be older than a count saved meanwhile.
  function handleGone({ id, name }: { id: string; name: string }) {
    forget(id);
    retried.current.delete(id);
    setItems((previous) =>
      typeof previous === "object" ? previous.filter((item) => item.id !== id) : previous,
    );
    setGone((previous) => [...previous.filter((other) => other.id !== id), { id, name }]);
    // Its form has nothing left to change.
    if (openForm === id || openForm === orderForm(id)) {
      setOpenForm(null);
      setSending(false);
    }
    // The recount window says it itself, and stays.
    if (openForm !== "recount") setFocus({ id: "removed-notice" });
  }

  // The form's own save found it removed. It has nothing left to save, also for a new item.
  function handleFormGone(item: { id: string; name: string }) {
    handleGone(item);
    setOpenForm(null);
    setSending(false);
  }

  function handleSaved(saved: Item) {
    const isNew = openForm === "new";
    setItems((previous) => {
      if (typeof previous !== "object") return previous;
      return isNew
        ? [...previous, saved]
        : previous.map((item) => (item.id === saved.id ? saved : item));
    });
    // The form's count is newer than one that was tapped before.
    forget(saved.id);
    setOpenForm(null);
    setDone({ title: isNew ? "All done, it’s in!" : "Saved, looking good!", text: saved.name });
    setFocus({ id: isNew ? "add-item" : `change-${saved.id}` });
  }

  // The alert point may be another now, and only the server works it out.
  function handleOrdered(item: Item, removed: boolean) {
    setOpenForm(null);
    setDone(
      removed
        ? { title: "Removed", text: `Order details of ${item.name}`, plain: true }
        : { title: "Saved, looking good!", text: item.name },
    );
    focusAfterLoad.current = orderForm(item.id);
    load();
  }

  async function handleRemove({ id, name }: Item) {
    if (sending || !confirm(`Remove ${name}?`)) return;
    setSending(true);
    setRemoving(id);
    setDone(null);
    setGone([]);
    setNotRemoved((previous) => new Set([...previous].filter((other) => other !== id)));
    // A count that arrived after the removal would bring the item back.
    sendWaiting();
    const result = await sendAfterChanges(() => removeItem(id));
    // The owner has left the screen meanwhile.
    if (!sectionRef.current) return;
    setSending(false);
    setRemoving(null);
    if (result === "loggedOut") onLoginEnded();
    else if (result === "failed") setNotRemoved((previous) => new Set(previous).add(id));
    else {
      setItems((previous) =>
        typeof previous === "object" ? previous.filter((item) => item.id !== id) : previous,
      );
      forget(id);
      setDone({ title: "Removed", text: name, plain: true });
      // The button that had the focus is gone. The page must not scroll to the message.
      savedRef.current?.focus({ preventScroll: true });
    }
  }

  function handleCounted(id: string, count: number) {
    setItems((previous) =>
      typeof previous === "object"
        ? previous.map((item) => (item.id === id ? { ...item, count } : item))
        : previous,
    );
    // The recount is newer than a count that was tapped before.
    forget(id);
  }

  function handleRecounted(saved: number, someGone: boolean) {
    setOpenForm(null);
    if (saved > 0) {
      setDone({
        title: "Saved, looking good!",
        text: saved === 1 ? "1 item counted" : `${saved} items counted`,
      });
    }
    setFocus({ id: someGone ? "removed-notice" : "recount" });
  }

  const formProps = {
    sending,
    onSendingChange: setSending,
    onStateChange: setFormState,
    onSaved: handleSaved,
    onGone: handleFormGone,
    onLoginEnded,
  };

  function handleStep(item: Item, step: 1 | -1) {
    setDone(null);
    setGone([]);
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
        {openForm !== "recount" && gone.length > 0 && (
          <div
            id="removed-notice"
            tabIndex={-1}
            className="flex flex-col gap-2 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/80 lg:max-w-xl"
          >
            {gone.map(({ id, name }) => (
              <RemovedNotice key={id} name={name} />
            ))}
          </div>
        )}
        {items === "loading" && (
          <p role="status" className={cn(cardClass, "lg:max-w-xl")}>
            Loading…
          </p>
        )}
        {items === "failed" && (
          <div className={cn(cardClass, "lg:max-w-xl")}>
            <p role="alert">
              The inventory can’t be shown right now. Check your connection, or try again in a
              moment.
            </p>
            <Button className="h-12 w-full rounded-xl text-base" onClick={load}>
              Try again
            </Button>
          </div>
        )}
        {typeof items === "object" && (
          <>
            {low > 0 && (
              <a
                href="#low-stock"
                className="flex min-h-11 items-center gap-2.5 rounded-xl border border-input bg-card px-4 py-2 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/80 lg:self-start"
              >
                <TriangleAlert aria-hidden="true" className="size-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  {low === 1 ? "1 thing is running low" : `${low} things are running low`}
                </span>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
              </a>
            )}
            {shown.length === 0 && (
              <p className={cn(cardClass, "lg:max-w-xl")}>
                Add your first item to keep count of it here.
              </p>
            )}
            {shown.length > 0 && (
              <Button
                id="recount"
                variant="outline"
                aria-haspopup="dialog"
                disabled={sending}
                focusableWhenDisabled
                className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50 lg:w-auto lg:self-start lg:px-6"
                onClick={() => openRecount()}
              >
                <ClipboardList aria-hidden="true" className="size-5" />
                Recount
              </Button>
            )}
            {shown.length > 0 && (
              <div
                className={cn(
                  "flex flex-col gap-5",
                  // Two groups sit side by side where there is room.
                  new Set(shown.map((item) => item.kind)).size > 1
                    ? "xl:grid xl:grid-cols-2 xl:items-start"
                    : "lg:max-w-xl",
                )}
              >
                {groups.map(({ kind, title }) => {
                  const list = shown.filter((item) => item.kind === kind);
                  return (
                    list.length > 0 && (
                      <div key={kind} className={cardClass}>
                        <h2 id={`group-${kind}`} className="font-heading text-2xl font-semibold">
                          {title}
                        </h2>
                        <ul
                          role="list"
                          aria-labelledby={`group-${kind}`}
                          className="-my-3 divide-y"
                        >
                          {list.map((item) => (
                            <ItemRow
                              key={item.id}
                              item={item}
                              state={counts.get(item.id)}
                              onStep={(step) => handleStep(item, step)}
                              onRetry={() => {
                                retried.current.add(item.id);
                                // Or a second failure says the same words, which are not read again.
                                setAnnouncement("");
                                sendNow(item.id);
                              }}
                              open={openForm === item.id}
                              sending={sending}
                              removing={removing === item.id}
                              notRemoved={notRemoved.has(item.id)}
                              supplier={supplierNames.get(item.orderDetails?.supplierId ?? "")}
                              onToggle={() => toggle(item.id)}
                              onOrder={() => toggle(orderForm(item.id))}
                              onRecount={() => openRecount(item.id)}
                              onRemove={() => void handleRemove(item)}
                            />
                          ))}
                        </ul>
                      </div>
                    )
                  );
                })}
              </div>
            )}
            <Button
              id="add-item"
              variant="outline"
              aria-expanded={openForm === "new"}
              disabled={sending}
              focusableWhenDisabled
              className="h-auto min-h-12 w-full rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50 lg:w-auto lg:self-start lg:px-6"
              onClick={() => toggle("new")}
            >
              {openForm === "new" ? "Close the form" : "Add an item"}
            </Button>
            {openForm === "new" && (
              <div className={cn(cardClass, "lg:max-w-xl")}>
                <ItemForm formId="new-item" {...formProps} />
              </div>
            )}
          </>
        )}
        <p role="status" data-testid="announcement" className="sr-only">
          {announcement}
        </p>
      </section>
      <SavedPopup ref={savedRef} message={done} />
      {openForm === "recount" && (
        <FormDialog
          title="Recount"
          busy={sending}
          onClose={() => toggle("recount")}
          returnFocus={() =>
            formState === "unconfirmed"
              ? sectionRef.current
              : // Neither button is there when every item was removed.
                (document.getElementById(`recount-item-${recountAt}`) ??
                document.getElementById("recount") ??
                sectionRef.current)
          }
        >
          <RecountForm
            // In the order on screen.
            items={groups.flatMap(({ kind }) => shown.filter((item) => item.kind === kind))}
            focusId={recountAt}
            sending={sending}
            onSendingChange={setSending}
            onStateChange={setFormState}
            onSending={(ids) => (recounting.current = ids)}
            removed={gone.map(({ name }) => name)}
            onCounted={handleCounted}
            onGone={handleGone}
            onDone={handleRecounted}
            onLoginEnded={onLoginEnded}
          />
        </FormDialog>
      )}
      {changing && (
        <FormDialog
          key={changing.id}
          title={`Change ${changing.name}`}
          busy={sending}
          onClose={() => toggle(changing.id)}
          // After a save that got no answer the list is loaded again, and its buttons with it.
          returnFocus={() =>
            formState === "unconfirmed"
              ? sectionRef.current
              : document.getElementById(`change-${changing.id}`)
          }
        >
          <ItemForm formId={`item-${changing.id}`} item={changing} {...formProps} />
        </FormDialog>
      )}
      {ordering && (
        <FormDialog
          key={orderForm(ordering.id)}
          title={`Ordering ${ordering.name}`}
          busy={sending}
          onClose={() => toggle(orderForm(ordering.id))}
          returnFocus={() => document.getElementById(orderForm(ordering.id)) ?? sectionRef.current}
        >
          <OrderDetailsForm
            formId={orderForm(ordering.id)}
            item={ordering}
            sending={sending}
            onSendingChange={setSending}
            onStateChange={setFormState}
            onSaved={(removed) => handleOrdered(ordering, removed)}
            onGone={handleFormGone}
            onLoginEnded={onLoginEnded}
          />
        </FormDialog>
      )}
    </>
  );
}

// The key of an item's order details form, and the id of the button that opens it.
const orderForm = (itemId: string) => `order-${itemId}`;

// A save is usually answered at once, so it is said only when it takes long. Until then the rows
// below don't move.
const slowSave = 2000;

function SlowSave() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), slowSave);
    return () => clearTimeout(timer);
  }, []);
  return slow && <p className="text-right text-sm">Saving…</p>;
}

const stepClass = "size-[48px] shrink-0 rounded-xl border-input bg-card aria-disabled:opacity-50";

function ItemRow({
  item,
  state,
  onStep,
  onRetry,
  open,
  sending,
  removing,
  notRemoved,
  supplier,
  onToggle,
  onOrder,
  onRecount,
  onRemove,
}: {
  item: Item;
  // Set while its count is not confirmed.
  state?: CountState;
  onStep: (step: 1 | -1) => void;
  onRetry: () => void;
  // Its window is open.
  open: boolean;
  sending: boolean;
  removing: boolean;
  // Its removal got no answer, so saving it could bring it back.
  notRemoved: boolean;
  // The name of the supplier it is ordered from, when it has one and the names could be loaded.
  supplier?: string;
  onToggle: () => void;
  onOrder: () => void;
  onRecount: () => void;
  onRemove: () => void;
}) {
  const low = isLow(item);
  const nameRef = useRef<HTMLHeadingElement>(null);
  // The open form holds the count, and counting an item that is being removed would bring it back.
  const fixed = open || removing || notRemoved;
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
            Warns at {formatCount(item.alertPoint ?? 0)}
          </span>
        </p>
      )}
      {item.count < 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="flex items-center gap-1.5 font-medium text-destructive">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            Below zero. Recount it.
          </p>
          <Button
            id={`recount-item-${item.id}`}
            variant="outline"
            aria-label={`Recount ${item.name}`}
            aria-haspopup="dialog"
            disabled={sending || notRemoved}
            focusableWhenDisabled
            className="ml-auto h-auto min-h-[48px] rounded-xl border-input bg-card px-4 text-base aria-disabled:opacity-50"
            onClick={onRecount}
          >
            Recount
          </Button>
        </div>
      )}
      {item.kind === "usedUp" && (
        <Button
          id={orderForm(item.id)}
          variant="ghost"
          aria-label={
            supplier
              ? `From ${supplier}: order details of ${item.name}`
              : item.orderDetails
                ? `Order details of ${item.name}`
                : `Choose a supplier for ${item.name}`
          }
          aria-haspopup="dialog"
          disabled={sending || notRemoved}
          focusableWhenDisabled
          className="-mx-2 h-auto min-h-11 justify-between gap-2 rounded-xl px-2 py-1 text-left text-base font-normal whitespace-normal text-muted-foreground aria-disabled:opacity-50"
          onClick={onOrder}
        >
          <span className="min-w-0 wrap-anywhere">
            {supplier
              ? `From ${supplier}`
              : item.orderDetails
                ? "Order details"
                : "Choose a supplier"}
          </span>
          <ChevronRight aria-hidden="true" className="size-5" />
        </Button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <div className="flex flex-wrap gap-[8px]">
          <Button
            id={`change-${item.id}`}
            variant="outline"
            aria-label={`Change ${item.name}`}
            aria-haspopup="dialog"
            disabled={sending || notRemoved}
            focusableWhenDisabled
            className="h-auto min-h-[48px] rounded-xl border-input bg-card px-[10px] text-base aria-disabled:opacity-50"
            onClick={onToggle}
          >
            Change
          </Button>
          <Button
            variant="ghost"
            aria-label={`Remove ${item.name}`}
            // Saving the open form could bring back an item whose removal got no answer.
            disabled={sending || open}
            focusableWhenDisabled
            className="h-[48px] w-[44px] rounded-xl text-muted-foreground aria-disabled:opacity-50"
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" className="size-5" />
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-[4px]">
          <Button
            variant="outline"
            aria-label={`One less ${item.name}`}
            disabled={fixed || item.count <= 0}
            focusableWhenDisabled
            className={stepClass}
            onClick={() => onStep(-1)}
          >
            <Minus aria-hidden="true" className="size-5" />
          </Button>
          <p className="min-w-[36px] text-center text-[length:min(1.5rem,7.5vw)] font-semibold whitespace-nowrap tabular-nums">
            <span className="sr-only">Count </span>
            <span data-testid="count">{formatCount(item.count)}</span>
          </p>
          <Button
            variant="outline"
            aria-label={`One more ${item.name}`}
            disabled={fixed || item.count < 0 || item.count >= maxCount}
            focusableWhenDisabled
            className={stepClass}
            onClick={() => onStep(1)}
          >
            <Plus aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </div>
      {state?.sending && !state.failed && <SlowSave />}
      {state?.failed && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <p className="flex items-center gap-1.5 font-medium text-destructive">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            Not saved
          </p>
          <Button
            variant="outline"
            aria-label={`Try again to save ${item.name}`}
            disabled={fixed}
            focusableWhenDisabled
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
      {notRemoved && (
        <ErrorMessage>
          Could not confirm that this is removed. Check your connection, then try again.
        </ErrorMessage>
      )}
    </li>
  );
}
