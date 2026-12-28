// The login is two HttpOnly cookies that the browser sends by itself: a 15-minute access token and
// a refresh token that works once. See "Login" in api/README.md. Sending a used refresh token
// looks like theft and ends the login, so all tabs take turns to change the cookies.

// What the tabs need to tell each other, because scripts cannot see the cookies:
// nothing when logged out, "ready" when logged in, or the time a refresh was sent.
const stateKey = "login";

// How long to wait for the answer to a refresh whose page was closed.
const abandonedRefreshTimeout = 10_000;

export function setLoggedIn(loggedIn: boolean) {
  if (loggedIn) localStorage.setItem(stateKey, "ready");
  else localStorage.removeItem(stateKey);
}

// Runs change while no other tab is changing the login.
export function changeLogin<T>(change: () => Promise<T>): Promise<T> {
  return navigator.locks.request("login", async () => {
    await waitForAbandonedRefresh();
    return change();
  }) as Promise<T>;
}

// The browser frees the lock when a page is closed, even if the answer to its refresh is still on
// the way. The new cookies have arrived once a private path answers.
async function waitForAbandonedRefresh() {
  const sentAt = Number(localStorage.getItem(stateKey));
  while (Date.now() - sentAt < abandonedRefreshTimeout) {
    if ((await fetch("/api/me")).ok) {
      setLoggedIn(true);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function refreshLogin(): Promise<boolean> {
  return changeLogin(async () => {
    if (localStorage.getItem(stateKey) === null) return false;
    localStorage.setItem(stateKey, String(Date.now()));
    // keepalive lets the answer arrive even when the page is closed.
    const response = await fetch("/api/refresh", { method: "POST", keepalive: true });
    if (response.status !== 204 && response.status !== 401) throw new Error("refresh failed");
    setLoggedIn(response.status === 204);
    return response.status === 204;
  });
}

// Fetches from a path that needs a login. When the access token has run out, it refreshes the
// login and tries once more.
export async function fetchPrivate(path: string, options?: RequestInit): Promise<Response> {
  const response = await fetch(path, options);
  if (response.status !== 401 || !(await refreshLogin())) return response;
  return fetch(path, options);
}
