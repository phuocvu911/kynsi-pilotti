// The session is an HttpOnly cookie that the browser sends by itself; nothing is stored here.

export type Session =
  | { status: "loggedIn"; email: string }
  | { status: "loggedOut" }
  | { status: "failed" };

export async function fetchSession(signal: AbortSignal): Promise<Session> {
  try {
    const response = await fetch("/api/me", { signal });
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
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (response.status === 204) return "ok";
    return response.status === 401 ? "wrongCredentials" : "failed";
  } catch {
    return "failed";
  }
}

export async function logOut(): Promise<"ok" | "failed"> {
  try {
    const response = await fetch("/api/logout", { method: "POST" });
    return response.status === 204 ? "ok" : "failed";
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
    const response = await fetch("/api/workers", { signal });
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
    const response = await fetch("/api/workers", {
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
