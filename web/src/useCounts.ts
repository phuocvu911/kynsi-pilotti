import { useEffect, useSyncExternalStore } from "react";
import { saveItem, type Item } from "@/api";

// How long after the last tap the count is sent.
const tapPause = 500;

export const maxCount = 100_000;

export const notWhole = "Not saved. Enter a whole number from 0 to 100 000.";

const numbers = new Intl.NumberFormat("fi-FI");
export const formatCount = (count: number) => numbers.format(count);

// Only what is used up has an alert point. Checked here too, as the count changes with each tap.
// The count is compared, as nothing can be on order yet.
export const isLow = ({ count, alertPoint }: Item) => alertPoint !== null && count <= alertPoint;

// Reads 1310 or 1 310. Anything else is null, such as 1,5.
export function inputToCount(text: string): number | null {
  const digits = text.replaceAll(/\s/g, "");
  return /^\d+$/.test(digits) && Number(digits) <= maxCount ? Number(digits) : null;
}

// The changes that are on their way. A list is loaded only after they have answered, or it could
// show what was there before them.
const onTheirWay = new Set<Promise<unknown>>();

export function track<T>(change: Promise<T>): Promise<T> {
  onTheirWay.add(change);
  void change.finally(() => onTheirWay.delete(change));
  return change;
}

export async function changesAnswered() {
  // An answer can send a newer count.
  while (onTheirWay.size > 0) await Promise.allSettled(onTheirWay);
}

// Confirmed by the owner, but sent only after what is on its way has been answered.
const waiting = new Set<Promise<unknown>>();
// A log out, which waits for those too.
const loggingOut = new Set<Promise<unknown>>();

// Known as waiting at once, so what waits for it can't get ahead of the change.
function sendLater<T>(
  among: Set<Promise<unknown>>,
  answered: () => Promise<void>,
  send: () => Promise<T>,
): Promise<T> {
  const change = answered().then(() => track(send()));
  among.add(change);
  void change.finally(() => among.delete(change));
  return change;
}

async function everythingAnswered() {
  while (onTheirWay.size > 0 || waiting.size > 0) {
    await Promise.allSettled([...onTheirWay, ...waiting]);
  }
}

export const sendAfterChanges = <T>(send: () => Promise<T>) =>
  sendLater(waiting, changesAnswered, send);

export const logOutAfterEverything = <T>(send: () => Promise<T>) =>
  sendLater(loggingOut, everythingAnswered, send);

// For loading a list. Nothing that is sent may wait for this: a log out would wait for itself.
export async function readyToLoad() {
  // What a failed log out held is sent before this goes on.
  await Promise.allSettled(loggingOut);
  await everythingAnswered();
}

// A count that the server has not confirmed.
interface Unconfirmed {
  item: Item;
  count: number;
  failed: boolean;
  sending: boolean;
  // Waits for more taps.
  timer?: ReturnType<typeof setTimeout>;
}

export type CountState = { count: number; failed: boolean; sending: boolean };

// What the screen does about an answer.
interface Screen {
  onSaved: (item: Item, count: number, alertPoint: number | null) => void;
  onFailed: (item: Item) => void;
  // It has been removed elsewhere, so its count is dropped.
  onGone: (item: Item) => void;
  onLoginEnded: () => void;
}

// Kept here, so that no count is lost when the screen closes or the login ends.
const entries = new Map<string, Unconfirmed>();
// Nothing while it is closed.
let screen: Screen | undefined;
// Nothing is sent while logging out.
let held = false;

// The entries as the screen draws them.
let shown: ReadonlyMap<string, CountState> = new Map();
let redraw: (() => void) | undefined;

function publish() {
  shown = new Map(
    [...entries].map(
      ([id, { count, failed, sending }]) => [id, { count, failed, sending }] as const,
    ),
  );
  redraw?.();
}

function subscribe(onChange: () => void) {
  redraw = onChange;
  return () => {
    redraw = undefined;
  };
}

const getShown = () => shown;

// For each item, one request is on its way at most, and the newest count goes next, so an older
// one can't arrive after it.
async function send(id: string) {
  const entry = entries.get(id);
  if (!entry || held) return;
  clearTimeout(entry.timer);
  entry.timer = undefined;
  // Its answer sends what is newer.
  if (entry.sending) return;
  entry.sending = true;
  entry.failed = false;
  publish();
  const { item, count } = entry;
  const { name, kind, reorderPoint } = item;
  const result = await track(saveItem(id, { name, kind, reorderPoint, count }));
  entry.sending = false;
  // Replaced meanwhile by a form or a removal, or dropped by logging out.
  if (entries.get(id) !== entry) return;
  if (result === "loggedOut") {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    entry.failed = true;
    publish();
    screen?.onLoginEnded();
    return;
  }
  if (result === "gone") {
    clearTimeout(entry.timer);
    entries.delete(id);
    publish();
    screen?.onGone(item);
    return;
  }
  const saved = typeof result === "object";
  if (saved) screen?.onSaved(item, count, result.alertPoint);
  // Still waiting for more taps.
  if (entry.timer !== undefined) return publish();
  if (entry.count !== count) {
    // Nothing is sent while logging out, so the sending ends here.
    if (held) publish();
    return send(id);
  }
  if (saved) entries.delete(id);
  else {
    entry.failed = true;
    screen?.onFailed(item);
  }
  publish();
}

// Sends what still waits for more taps.
function sendWaiting() {
  for (const [id, { timer }] of entries) if (timer !== undefined) void send(id);
}

export function holdCounts() {
  held = true;
}

// When logging out did not work.
export function releaseCounts() {
  held = false;
  for (const [id, { failed }] of entries) if (!failed) void send(id);
}

// After logging out, which the owner was asked about.
export function clearCounts() {
  for (const { timer } of entries.values()) clearTimeout(timer);
  entries.clear();
  held = false;
  publish();
}

// The counts changed by tapping.
export function useCounts({ onSaved, onFailed, onGone, onLoginEnded }: Screen) {
  const counts = useSyncExternalStore(subscribe, getShown);

  // With the newest of what the screen does.
  useEffect(() => {
    screen = { onSaved, onFailed, onGone, onLoginEnded };
  });

  useEffect(() => {
    // The page or the screen may not be there when the wait is over.
    const whenHidden = () => {
      if (document.visibilityState === "hidden") sendWaiting();
    };
    document.addEventListener("visibilitychange", whenHidden);
    return () => {
      document.removeEventListener("visibilitychange", whenHidden);
      screen = undefined;
      sendWaiting();
    };
  }, []);

  return {
    counts,
    // The item holds the count that is on screen.
    change: (item: Item, step: 1 | -1) => {
      const { id } = item;
      let entry = entries.get(id);
      const before = entry?.count ?? item.count;
      // Counting on from below zero would save a number that nobody counted. It takes a recount.
      if (before < 0) return;
      const count = Math.min(maxCount, Math.max(0, before + step));
      if (count === before) return;
      entry ??= { item, count, failed: false, sending: false };
      entries.set(id, entry);
      entry.count = count;
      entry.failed = false;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => void send(id), tapPause);
      publish();
    },
    sendNow: (id: string) => void send(id),
    sendWaiting,
    // After the list is loaded: a kept count goes with the item as it is now, or is dropped with it.
    refresh: (items: Item[]) => {
      const byId = new Map(items.map((item) => [item.id, item]));
      for (const [id, entry] of entries) {
        const item = byId.get(id);
        if (item) entry.item = item;
        else entries.delete(id);
      }
      publish();
    },
    // For an item whose count no longer matters, or is saved some other way.
    forget: (id: string) => {
      clearTimeout(entries.get(id)?.timer);
      entries.delete(id);
      publish();
    },
  };
}
