import { changeLogin, fetchPrivate, setLoggedIn } from "@/login";

export type Session =
  | { status: "loggedIn"; email: string }
  | { status: "loggedOut" }
  | { status: "failed" };

export async function fetchSession(signal: AbortSignal): Promise<Session> {
  try {
    const response = await fetchPrivate("/api/me", { signal });
    if (response.status === 401) return { status: "loggedOut" };
    if (response.status !== 200) return { status: "failed" };
    const body = (await response.json()) as { email?: unknown } | null;
    if (typeof body?.email !== "string") return { status: "failed" };
    return { status: "loggedIn", email: body.email };
  } catch {
    return { status: "failed" };
  }
}

export async function logIn(
  email: string,
  password: string,
): Promise<"ok" | "wrongCredentials" | "failed"> {
  try {
    const status = await changeLogin(async () => {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (response.status === 204) setLoggedIn(true);
      return response.status;
    });
    if (status === 204) return "ok";
    return status === 401 ? "wrongCredentials" : "failed";
  } catch {
    return "failed";
  }
}

export async function logOut(): Promise<"ok" | "failed"> {
  try {
    const status = await changeLogin(async () => {
      const response = await fetch("/api/logout", { method: "POST" });
      if (response.status === 204) setLoggedIn(false);
      return response.status;
    });
    return status === 204 ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

export type WorkerKind = "employee" | "chair_renter";

export interface Worker {
  id: number;
  name: string;
  kind: WorkerKind;
}

export async function fetchWorkers(
  signal: AbortSignal,
): Promise<Worker[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/workers", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { workers: Worker[] }).workers;
  } catch {
    return "failed";
  }
}

export async function addWorker(
  name: string,
  kind: WorkerKind,
): Promise<"ok" | "invalid" | "nameTaken" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, kind }),
    });
    if (response.status === 201) return "ok";
    if (response.status === 400) return "invalid";
    if (response.status === 401) return "loggedOut";
    return response.status === 409 ? "nameTaken" : "failed";
  } catch {
    return "failed";
  }
}

// What one employee sold in a day, including VAT.
export interface Total {
  workerId: number;
  amountCents: number;
}

export async function fetchSales(
  day: string,
  signal: AbortSignal,
): Promise<Total[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/sales/${day}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { sales: Total[] }).sales;
  } catch {
    return "failed";
  }
}

export async function saveSales(
  day: string,
  { workerId, amountCents }: Total,
): Promise<"ok" | "invalid" | "closed" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/sales/${day}/${workerId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) return "invalid";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// An employee's percentage from a day until their next one.
export interface Split {
  workerId: number;
  from: string;
  basisPoints: number;
}

export async function fetchSplits(signal: AbortSignal): Promise<Split[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/splits", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { splits: Split[] }).splits;
  } catch {
    return "failed";
  }
}

export async function saveSplit({
  workerId,
  from,
  basisPoints,
}: Split): Promise<"ok" | "closed" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/splits/${from}/${workerId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ basisPoints }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeSplit({
  workerId,
  from,
}: Split): Promise<"ok" | "closed" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/splits/${from}/${workerId}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// An employee's sales and share for a month. An amount is null when a number it needs is missing.
export interface Share {
  workerId: number;
  salesCents: number;
  // Corrects sales of closed months. The amounts below include it.
  correctionCents: number;
  salesWithoutVatCents: number | null;
  shareCents: number | null;
  missing: { what: "percentage" | "vatRate"; day: string } | null;
}

// The month is written as YYYY-MM.
export async function fetchShares(
  month: string,
  signal: AbortSignal,
): Promise<Share[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/shares/${month}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { shares: Share[] }).shares;
  } catch {
    return "failed";
  }
}

// The newest closed month as YYYY-MM. Every month before it is closed too.
export async function fetchClosedThrough(
  signal: AbortSignal,
): Promise<{ month: string | null } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/closed-months", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    const body = (await response.json()) as { closedThrough: string | null };
    return { month: body.closedThrough };
  } catch {
    return "failed";
  }
}

export async function closeMonth(
  month: string,
  // The shares the owner saw. The server refuses to close the month with other ones.
  shares: Share[],
): Promise<"ok" | { closeFirst: string } | "refused" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/closed-months/${month}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shares: shares.map(({ workerId, shareCents }) => ({ workerId, shareCents })),
      }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 409) {
      const { closeFirst } = (await response.json()) as { closeFirst?: string };
      return closeFirst === undefined ? "refused" : { closeFirst };
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// Adds an amount to what an employee sold on a day in a closed month. Negative takes sales back.
export interface Correction {
  // A UUID made here, so that sending it again after a lost answer doesn't pay it twice.
  id: string;
  workerId: number;
  day: string;
  amountCents: number;
}

// The corrections paid in a month.
export async function fetchCorrections(
  month: string,
  signal: AbortSignal,
): Promise<Correction[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/corrections/${month}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { corrections: Correction[] }).corrections;
  } catch {
    return "failed";
  }
}

// "alreadySaved" means that the server has another correction with this id, from an earlier try.
export async function saveCorrection({
  id,
  ...body
}: Correction): Promise<"ok" | "alreadySaved" | { refused: string } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/corrections/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 204) return "ok";
    if (response.status === 409) {
      const { error } = (await response.json()) as { error: string };
      return error === "another correction has that id" ? "alreadySaved" : { refused: error };
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeCorrection(
  id: string,
): Promise<"ok" | { refused: string } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/corrections/${id}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    if (response.status === 409) {
      const { error } = (await response.json()) as { error: string };
      return { refused: error };
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}
