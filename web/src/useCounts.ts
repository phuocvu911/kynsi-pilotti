import { useEffect, useRef, useState } from "react";
import { saveItem, type Item } from "@/api";

// How long after the last tap the count is sent.
const tapPause = 500;

export const maxCount = 100_000;

// A count that the server has not confirmed.
interface Unconfirmed {
  item: Item;
  count: number;
  failed: boolean;
  sending: boolean;
  // Waits for more taps.
  timer?: ReturnType<typeof setTimeout>;
}

export type CountState = { count: number; failed: boolean };

// The counts changed by tapping. For each item, one request is on its way at most, and the newest
// count goes next, so an older one can't arrive after it.
export function useCounts({
  onSaved,
  onFailed,
  onLoginEnded,
}: {
  onSaved: (item: Item, count: number) => void;
  onFailed: (item: Item) => void;
  onLoginEnded: () => void;
}) {
  const entries = useRef(new Map<string, Unconfirmed>());
  const [shown, setShown] = useState<ReadonlyMap<string, CountState>>(new Map());
  const publish = () =>
    setShown(
      new Map(
        [...entries.current].map(([id, { count, failed }]) => [id, { count, failed }] as const),
      ),
    );

  async function send(id: string) {
    const entry = entries.current.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    // Its answer sends what is newer.
    if (entry.sending) return;
    entry.sending = true;
    entry.failed = false;
    publish();
    const { item, count } = entry;
    const { name, kind, warnAt } = item;
    const result = await saveItem(id, { name, kind, warnAt, count });
    entry.sending = false;
    // Replaced meanwhile by a form or a removal.
    if (entries.current.get(id) !== entry) return;
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (result === "ok") onSaved(item, count);
    // Still waiting for more taps.
    if (entry.timer !== undefined) return publish();
    if (entry.count !== count) return send(id);
    if (result === "ok") entries.current.delete(id);
    else {
      entry.failed = true;
      onFailed(item);
    }
    publish();
  }

  // The newest send, for the listeners and timers that outlive a render.
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });

  return {
    counts: shown,
    // The item holds the count that is on screen.
    change: (item: Item, step: 1 | -1) => {
      const { id } = item;
      let entry = entries.current.get(id);
      const before = entry?.count ?? item.count;
      const count = Math.min(maxCount, Math.max(0, before + step));
      if (count === before) return;
      entry ??= { item, count, failed: false, sending: false };
      entries.current.set(id, entry);
      entry.count = count;
      entry.failed = false;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => void sendRef.current(id), tapPause);
      publish();
    },
    sendNow: (id: string) => void send(id),
    // For an item whose count no longer matters, or is saved some other way.
    forget: (id: string) => {
      clearTimeout(entries.current.get(id)?.timer);
      entries.current.delete(id);
      publish();
    },
  };
}
