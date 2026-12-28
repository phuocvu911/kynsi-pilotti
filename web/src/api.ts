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
