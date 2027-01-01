import { changeLogin, fetchPrivate, setLoggedIn } from "@/login";

export type Session =
  | { status: "loggedIn"; email: string }
  | { status: "loggedOut" }
  | { status: "noOwner" }
  | { status: "failed" };

export async function fetchSession(signal: AbortSignal): Promise<Session> {
  try {
    const response = await fetchPrivate("/api/me", { signal });
    if (response.status === 401) return await fetchRegistration(signal);
    if (response.status !== 200) return { status: "failed" };
    const body = (await response.json()) as { email?: unknown } | null;
    if (typeof body?.email !== "string") return { status: "failed" };
    return { status: "loggedIn", email: body.email };
  } catch {
    return { status: "failed" };
  }
}

// Without a login, whether there is one to log in with or it has yet to be made.
async function fetchRegistration(signal: AbortSignal): Promise<Session> {
  const response = await fetch("/api/registration", { signal });
  if (response.status !== 200) return { status: "failed" };
  const body = (await response.json()) as { open?: unknown } | null;
  if (typeof body?.open !== "boolean") return { status: "failed" };
  return { status: body.open ? "noOwner" : "loggedOut" };
}

export async function register(
  email: string,
  password: string,
): Promise<"ok" | "invalid" | "ownerExists" | "failed"> {
  try {
    const status = await changeLogin(async () => {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (response.status === 204) setLoggedIn(true);
      return response.status;
    });
    if (status === 204) return "ok";
    if (status === 400) return "invalid";
    return status === 409 ? "ownerExists" : "failed";
  } catch {
    return "failed";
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

// A request that gets no answer in this time counts as one without an answer.
const answerTimeout = 15_000;

async function sendWithTimeout(path: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), answerTimeout);
  // Renewing the login may hang too, and the signal does not reach it.
  const gaveUp = new Promise<never>((_, reject) =>
    controller.signal.addEventListener("abort", () => reject(new Error("no answer"))),
  );
  // The caller can give up sooner. Listened for here, so that gaveUp hears an abort from before.
  const { signal } = options;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  try {
    // keepalive lets a change arrive even when the page is closed.
    const answer = fetchPrivate(path, {
      ...options,
      signal: controller.signal,
      keepalive: true,
    });
    // The time covers the body too, which can stop after the headers. The clone leaves it unread
    // for the caller.
    const whole = answer.then(async (response) => {
      await response.clone().arrayBuffer();
      return response;
    });
    return await Promise.race([whole, gaveUp]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export type WorkerKind = "employee" | "chair_renter";

export interface Worker {
  id: number;
  name: string;
  kind: WorkerKind;
  // Their last day at the salon, only when they have been removed.
  lastDay?: string;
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

export async function renameWorker(
  id: number,
  name: string,
): Promise<"ok" | "invalid" | "nameTaken" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/workers/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (response.status === 200) return "ok";
    if (response.status === 400) return "invalid";
    if (response.status === 401) return "loggedOut";
    return response.status === 409 ? "nameTaken" : "failed";
  } catch {
    return "failed";
  }
}

// Removes a worker from the app. Sending the same again changes nothing.
export async function removeWorker(
  id: number,
  lastDay: string,
): Promise<
  | "ok"
  | { latestSale: string }
  | { invoicedMonth: string }
  | { removedWith: string }
  | "loggedOut"
  | "failed"
> {
  try {
    const response = await sendWithTimeout(`/api/workers/${id}/last-day`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lastDay }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 401) return "loggedOut";
    if (response.status !== 409) return "failed";
    const body = (await response.json()) as {
      latestSale?: string;
      invoicedMonth?: string;
      lastDay?: string;
    };
    if (body.latestSale) return { latestSale: body.latestSale };
    if (body.invoicedMonth) return { invoicedMonth: body.invoicedMonth };
    return body.lastDay ? { removedWith: body.lastDay } : "failed";
  } catch {
    return "failed";
  }
}

// Everything kept about one worker.
export interface WorkerRecord {
  worker: Worker;
  sales: { day: string; amountCents: number }[];
  // Each month with sales or corrections, as the split shows it.
  months: (Share & { month: string; closed: boolean })[];
  splits: Split[];
  corrections: (Correction & { paidMonth: string })[];
  renter: Renter | null;
  // Credit notes too, the newest first.
  invoices: (Invoice & { issuedOn: string })[];
}

export async function fetchRecord(
  id: number,
  signal: AbortSignal,
): Promise<WorkerRecord | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/workers/${id}/record`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return (await response.json()) as WorkerRecord;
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
): Promise<"ok" | "invalid" | "closed" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/sales/${day}/${workerId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) return "invalid";
    if (response.status === 404) return "gone";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// A percentage from a day until the next one.
export interface Percentage {
  from: string;
  basisPoints: number;
}

// An employee's percentage of their sales.
export interface Split extends Percentage {
  workerId: number;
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
}: Split): Promise<"ok" | "closed" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/splits/${from}/${workerId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ basisPoints }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 404) return "gone";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeSplit({
  workerId,
  from,
}: Split): Promise<"ok" | "closed" | "kept" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/splits/${from}/${workerId}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    if (response.status === 409) {
      const { error } = (await response.json()) as { error: string };
      // Nothing of a removed worker is deleted.
      return error.startsWith("they have been removed") ? "kept" : "closed";
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// A percentage of the whole salon, such as the employer costs. Each kind has an address of its own.
async function fetchRates<Key extends string>(
  path: string,
  key: Key,
  signal: AbortSignal,
): Promise<Percentage[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(path, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as Record<Key, Percentage[]>)[key];
  } catch {
    return "failed";
  }
}

async function saveRate(
  path: string,
  { from, basisPoints }: Percentage,
): Promise<"ok" | "closed" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`${path}/${from}`, {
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

async function removeRate(
  path: string,
  { from }: Percentage,
): Promise<"ok" | "closed" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`${path}/${from}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    if (response.status === 409) return "closed";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// What the salon pays on top of pay, as a percentage of it.
export const fetchEmployerCostRates = (signal: AbortSignal) =>
  fetchRates("/api/employer-cost-rates", "employerCostRates", signal);
export const saveEmployerCostRate = (rate: Percentage) =>
  saveRate("/api/employer-cost-rates", rate);
export const removeEmployerCostRate = (rate: Percentage) =>
  removeRate("/api/employer-cost-rates", rate);

// The VAT the salon owes for a month, before the VAT on what it bought.
export interface VatEstimate {
  salesCents: number;
  // Null when a day with sales has no VAT rate, which noRateOn then names.
  salesVatCents: number | null;
  // Invoiced rent without VAT.
  rentCents: number;
  rentVatCents: number;
  noRateOn: string | null;
}

export async function fetchVat(
  month: string,
  signal: AbortSignal,
): Promise<VatEstimate | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/vat/${month}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return (await response.json()) as VatEstimate;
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
}: Correction): Promise<
  "ok" | "alreadySaved" | "gone" | { refused: string } | "loggedOut" | "failed"
> {
  try {
    const response = await fetchPrivate(`/api/corrections/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 204) return "ok";
    // Removed meanwhile, and the day is after their last one.
    if (response.status === 404) return "gone";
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

// The salon, as its invoices show it.
export interface Business {
  name: string;
  businessId: string;
  street: string;
  postalCode: string;
  city: string;
  iban: string;
}

// A chair renter, as their invoices show them. The rent is for a month, without VAT.
export interface Renter extends Omit<Business, "iban"> {
  rentCents: number;
  chargesVat: boolean;
}

export async function fetchBusiness(
  signal: AbortSignal,
): Promise<{ business: Business | null } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/business", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return (await response.json()) as { business: Business | null };
  } catch {
    return "failed";
  }
}

export async function fetchRenters(
  signal: AbortSignal,
): Promise<{ workerId: number; details: Renter | null }[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/renters", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { renters: { workerId: number; details: Renter | null }[] })
      .renters;
  } catch {
    return "failed";
  }
}

export const saveBusiness = (business: Business) => saveDetails("/api/business", business);

export const saveRenter = (workerId: number, renter: Renter) =>
  saveDetails(`/api/renters/${workerId}`, renter);

async function saveDetails(
  path: string,
  details: Business | Renter,
): Promise<"ok" | { field: string } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) {
      const { field } = (await response.json()) as { field?: string };
      return field ? { field } : "failed";
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// An invoice, or a credit note that cancels one.
export interface Invoice {
  number: number;
  workerId: number;
  month: string;
  dueOn: string | null;
  totalCents: number;
  // The invoice that this credit note cancels.
  credits: number | null;
  // The credit note that cancels this invoice.
  creditedBy: number | null;
}

export async function fetchInvoices(
  signal: AbortSignal,
): Promise<Invoice[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/invoices", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { invoices: Invoice[] }).invoices;
  } catch {
    return "failed";
  }
}

// Makes the renter's invoice for a month. When there is one already, the server makes no other.
export const makeInvoice = (workerId: number, month: string) =>
  sendInvoiceChange("/api/invoices", { workerId, month });

// Cancels an invoice with a credit note. When it is cancelled already, the server makes no other.
export const cancelInvoice = (number: number) =>
  sendInvoiceChange(`/api/invoices/${number}/credit`);

async function sendInvoiceChange(
  path: string,
  body?: object,
): Promise<"ok" | { refused: string } | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (response.ok) return "ok";
    // 404 is a renter removed meanwhile, billed for after their last day.
    if (response.status === 404 || response.status === 409) {
      return { refused: ((await response.json()) as { error: string }).error };
    }
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// Something the salon paid for.
export interface Cost {
  // A UUID made here, so that sending it again after a lost answer adds nothing twice.
  id: string;
  // The day on the receipt.
  day: string;
  name: string;
  // With VAT.
  amountCents: number;
  vatBasisPoints: number;
}

export async function fetchCosts(
  month: string,
  signal: AbortSignal,
): Promise<Cost[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/costs/${month}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { costs: Cost[] }).costs;
  } catch {
    return "failed";
  }
}

// Adds the cost, or replaces the one with its id.
export async function saveCost({
  id,
  ...body
}: Cost): Promise<"ok" | "invalid" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/costs/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) return "invalid";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeCost(id: string): Promise<"ok" | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/costs/${id}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// What was read from a photo of a receipt. A value that was not read is null.
export interface ReceiptValues {
  name: string | null;
  day: string | null;
  // With VAT.
  amountCents: number | null;
  vatBasisPoints: number | null;
}

// Sending and reading a photo is slow. The server gives up first.
const scanTimeout = 90_000;

// Reads a photo of a receipt. Nothing is stored. Without keepalive, which takes only 64 kB.
export async function scanReceipt(
  photo: Blob,
  signal: AbortSignal,
): Promise<ReceiptValues | "unusable" | "unreadable" | "notSetUp" | "loggedOut" | "failed"> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  if (signal.aborted) abort();
  const timer = setTimeout(abort, scanTimeout);
  // Renewing the login may hang too, and the signal does not reach it.
  const gaveUp = new Promise<never>((_, reject) =>
    controller.signal.addEventListener("abort", () => reject(new Error("no answer"))),
  );
  try {
    // With a run-out access token the server answers without reading the photo and hangs up, which
    // a proxy in between turns into an error of its own, and the login would never be renewed. So
    // it is renewed with a small request first.
    const me = fetchPrivate("/api/me", { signal: controller.signal });
    const session = await Promise.race([me, gaveUp]);
    if (session.status === 401) return "loggedOut";
    if (session.status !== 200) return "failed";
    const answer = fetchPrivate("/api/receipt-scans", {
      method: "POST",
      headers: { "Content-Type": photo.type },
      body: photo,
      signal: controller.signal,
    });
    const response = await Promise.race([answer, gaveUp]);
    if (response.status === 200) return (await response.json()) as ReceiptValues;
    if (response.status === 400 || response.status === 413) return "unusable";
    if (response.status === 401) return "loggedOut";
    if (response.status === 422) return "unreadable";
    return response.status === 503 ? "notSetUp" : "failed";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

// What a month leaves the salon, as an estimate. An amount is null when a number it needs is missing.
export interface ProfitEstimate {
  // Sales and rent are without VAT.
  salesCents: number | null;
  rentCents: number;
  payCents: number | null;
  employerCostsCents: number | null;
  costsCents: number;
  profitCents: number | null;
  missing: { what: "vatRate" | "percentage" | "employerCostRate"; day: string } | null;
}

export async function fetchProfit(
  month: string,
  signal: AbortSignal,
): Promise<ProfitEstimate | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate(`/api/profit/${month}`, { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return (await response.json()) as ProfitEstimate;
  } catch {
    return "failed";
  }
}

export type ItemKind = "usedUp" | "lasts";
export type ItemUnit = "ml" | "pieces" | "bottles";

// Something in stock, as it is saved.
export interface ItemValues {
  name: string;
  kind: ItemKind;
  count: number;
  // The reorder point of what is used up, null for what lasts.
  reorderPoint: number | null;
}

// What ordering a used up item needs, besides its reorder point. Amounts are in the item's unit.
export interface OrderDetails {
  supplierId: string;
  // What should be left when a delivery arrives.
  safetyStock: number;
  // At this or below, it may be added to an order that is placed anyway.
  canOrderPoint: number;
  // How much an order should fill it up to.
  targetLevel: number;
  packSize: number;
  // With VAT.
  packPriceCents: number;
  // Null if it fits every gel system.
  gelSystem: string | null;
  flammable: boolean;
}

export interface Item extends ItemValues {
  // A UUID made here, so that sending it again after a lost answer adds nothing twice.
  id: string;
  // What its count is in. Saving the item leaves it as it is.
  unit: ItemUnit;
  // At this count or below, what is used up is low. Null for what lasts. The server works it out.
  alertPoint: number | null;
  // Null for what has no supplier.
  orderDetails: OrderDetails | null;
}

export async function fetchItems(signal: AbortSignal): Promise<Item[] | "loggedOut" | "failed"> {
  try {
    const response = await fetchPrivate("/api/inventory", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { items: Item[] }).items;
  } catch {
    return "failed";
  }
}

// Stores the whole item. Sending the same again changes nothing.
export async function saveItem(
  id: string,
  values: ItemValues,
  // "gone" means that the item has been removed elsewhere.
): Promise<Pick<Item, "alertPoint"> | "invalid" | "nameTaken" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/inventory/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (response.status === 200) {
      const body = (await response.json()) as { alertPoint?: unknown } | null;
      const alertPoint = body?.alertPoint;
      return alertPoint === null || typeof alertPoint === "number" ? { alertPoint } : "failed";
    }
    if (response.status === 400) return "invalid";
    if (response.status === 401) return "loggedOut";
    if (response.status === 404) return "gone";
    return response.status === 409 ? "nameTaken" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeItem(id: string): Promise<"ok" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/inventory/${id}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// Replaces an item's order details. Saving the same again changes nothing.
export async function saveOrderDetails(
  id: string,
  details: OrderDetails,
): Promise<"ok" | "invalid" | "noSupplier" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/inventory/${id}/order-details`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) {
      // Only an answer about the supplier makes it certain that it is the supplier.
      const { error } = (await response.json()) as { error: string };
      return error === "there is no such supplier" ? "noSupplier" : "invalid";
    }
    if (response.status === 404) return "gone";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeOrderDetails(
  id: string,
): Promise<"ok" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/inventory/${id}/order-details`, {
      method: "DELETE",
    });
    if (response.status === 204) return "ok";
    if (response.status === 404) return "gone";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// Stores what the owner counted. A key is applied once, so sending it again after a lost answer
// counts nothing twice.
export async function recountItem(
  id: string,
  // A UUID made here.
  key: string,
  counted: number,
): Promise<"ok" | "gone" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/inventory/${id}/movements/${key}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "stocktake", counted }),
    });
    if (response.status === 204) return "ok";
    if (response.status === 404) return "gone";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}

// A shop the salon orders from. The amounts include VAT.
export interface Supplier {
  // A UUID made here.
  id: string;
  name: string;
  // The days from placing an order to getting it.
  leadTimeDays: number;
  // The order from which shipping is free, or null if it never is.
  freeShippingCents: number | null;
  shippingFeeCents: number;
  // The day the owner checked these terms.
  termsCheckedOn: string;
}

export async function fetchSuppliers(
  signal: AbortSignal,
): Promise<Supplier[] | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout("/api/suppliers", { signal });
    if (response.status === 401) return "loggedOut";
    if (response.status !== 200) return "failed";
    return ((await response.json()) as { suppliers: Supplier[] }).suppliers;
  } catch {
    return "failed";
  }
}

// Saving the same again with the same id changes nothing.
export async function saveSupplier({
  id,
  ...values
}: Supplier): Promise<"ok" | "invalid" | "invalidName" | "nameTaken" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/suppliers/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (response.status === 204) return "ok";
    if (response.status === 400) {
      // Only an answer about the name makes it certain which field is wrong.
      const { error } = (await response.json()) as { error: string };
      return error.startsWith("the name") ? "invalidName" : "invalid";
    }
    if (response.status === 401) return "loggedOut";
    return response.status === 409 ? "nameTaken" : "failed";
  } catch {
    return "failed";
  }
}

export async function removeSupplier(
  id: string,
  // "inUse" means that an item is ordered from it.
): Promise<"ok" | "inUse" | "loggedOut" | "failed"> {
  try {
    const response = await sendWithTimeout(`/api/suppliers/${id}`, { method: "DELETE" });
    // 404 means that it is already gone.
    if (response.status === 204 || response.status === 404) return "ok";
    if (response.status === 409) return "inUse";
    return response.status === 401 ? "loggedOut" : "failed";
  } catch {
    return "failed";
  }
}
