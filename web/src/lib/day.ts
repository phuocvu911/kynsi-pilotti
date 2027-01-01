// A day is written as YYYY-MM-DD, with no time or time zone.

export function today(): string {
  const now = new Date();
  return toDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

// The server takes no day after today in Finland, which a device elsewhere may be past.
export function todayInFinland(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date());
}

export function addDays(day: string, days: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

export function formatDay(day: string): string {
  return new Date(day).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    // Only when it is not this year.
    year: day.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  });
}

export function formatDate(day: string): string {
  return new Date(day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A month is written as YYYY-MM.
export function addMonths(month: string, months: number): string {
  const date = new Date(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return toDay(date).slice(0, 7);
}

// Every month up to closedThrough is closed. It is null when none is.
export function isClosed(month: string, closedThrough: string | null): boolean {
  return closedThrough !== null && month <= closedThrough;
}

export function formatMonth(month: string): string {
  return new Date(`${month}-01`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
