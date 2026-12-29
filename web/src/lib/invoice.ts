import { fetchSession, type Invoice } from "@/api";
import { formatDate } from "@/lib/day";

// Opens an invoice's PDF in a new tab.
export async function openInvoice(number: number): Promise<"ok" | "loggedOut" | "failed"> {
  // Safari only allows a new tab right after the tap, so it opens before the login is checked.
  const tab = window.open("", "_blank");
  // Opening the file can't refresh the login by itself.
  const session = await fetchSession(new AbortController().signal);
  if (session.status === "loggedIn" && tab) {
    tab.location.href = `/api/invoices/${number}/pdf`;
    return "ok";
  }
  tab?.close();
  return session.status === "loggedOut" ? "loggedOut" : "failed";
}

export function describeState({ credits, creditedBy, dueOn }: Invoice): string {
  if (credits !== null) return `Cancels invoice ${credits}`;
  if (creditedBy !== null) return `Cancelled by credit note ${creditedBy}`;
  return dueOn ? `Due ${formatDate(dueOn)}` : "";
}
