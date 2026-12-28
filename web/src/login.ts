// The login is two HttpOnly cookies that the browser sends by itself: a 15-minute access token and
// a refresh token that works once. See "Login" in api/README.md. Sending a used refresh token
// looks like theft and ends the login, so all tabs take turns to change the cookies.

// What the tabs need to tell each other, because scripts cannot see the cookies:
// "loggedOut", "loggedIn", or the time a refresh was sent. Empty means unknown, because Safari
// clears local storage after a week without a visit but keeps the cookies.
const stateKey = "login";

// How long to wait for the answer to a refresh whose page was closed.
const abandonedRefreshTimeout = 10_000;

export function setLoggedIn(loggedIn: boolean) {
  localStorage.setItem(stateKey, loggedIn ? "loggedIn" : "loggedOut");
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
  // A time in the future means the clock was set back.
  while (sentAt <= Date.now() && Date.now() - sentAt < abandonedRefreshTimeout) {
    if (await isLoggedIn()) {
      setLoggedIn(true);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function isLoggedIn(): Promise<boolean> {
  return (await fetch("/api/me")).ok;
}

function refreshLogin(): Promise<boolean> {
  return changeLogin(async () => {
    if (localStorage.getItem(stateKey) === "loggedOut") return false;
    // Another tab may have refreshed while this one waited for its turn.
    if (await isLoggedIn()) return true;
    localStorage.setItem(stateKey, String(Date.now()));
    // keepalive lets the answer arrive even when the page is closed.
    const response = await fetch("/api/refresh", { method: "POST", keepalive: true });
    setLoggedIn(response.status !== 401);
    if (response.status !== 204 && response.status !== 401) throw new Error("refresh failed");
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
