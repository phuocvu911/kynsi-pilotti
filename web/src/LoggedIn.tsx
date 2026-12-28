import { useEffect, useState } from "react";
import { logOut } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Sales } from "@/Sales";
import { Workers } from "@/Workers";

// The address holds the open screen, so that reloading and the back button work.
const screens = {
  "#sales": { label: "Sales", Screen: Sales },
  "#workers": { label: "Workers", Screen: Workers },
};

function isScreen(hash: string): hash is keyof typeof screens {
  return Object.hasOwn(screens, hash);
}

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return hash;
}

export function LoggedIn({
  email,
  focusOnOpen,
  onLoggedOut,
  onLoginEnded,
}: {
  email: string;
  focusOnOpen: boolean;
  onLoggedOut: () => void;
  onLoginEnded: () => void;
}) {
  const hash = useHash();
  const [openedHash] = useState(hash);
  const current = isScreen(hash) ? hash : "#sales";
  const { Screen } = screens[current];
  const [lateFailure, setLateFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleLogOut() {
    setSending(true);
    setFailed(false);
    if ((await logOut()) === "ok") {
      onLoggedOut();
      return;
    }
    setSending(false);
    setFailed(true);
  }

  return (
    <>
      <nav aria-label="Screens" className="mb-8 flex gap-1 rounded-2xl bg-secondary p-1">
        {Object.entries(screens).map(([screenHash, { label }]) => (
          <a
            key={screenHash}
            href={screenHash}
            aria-current={screenHash === current ? "page" : undefined}
            className="flex min-h-11 flex-1 items-center justify-center rounded-xl font-medium text-secondary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/80 aria-[current=page]:bg-card aria-[current=page]:shadow-sm"
          >
            {label}
          </a>
        ))}
      </nav>
      {lateFailure && (
        <div className="mb-5 flex flex-col gap-2">
          <ErrorMessage>{lateFailure} Go back to that day and enter it again.</ErrorMessage>
          <Button
            variant="outline"
            className="h-12 w-full rounded-xl border-input bg-card text-base"
            onClick={() => setLateFailure(null)}
          >
            OK
          </Button>
        </div>
      )}
      <Screen
        focusOnOpen={focusOnOpen || hash !== openedHash}
        onLateFailure={setLateFailure}
        onLoginEnded={onLoginEnded}
      />
      <footer className="mt-10 flex flex-col gap-4 text-center">
        <p className="text-sm text-muted-foreground wrap-anywhere">Logged in as {email}</p>
        {failed && (
          <ErrorMessage>Could not confirm that you are logged out. Try again.</ErrorMessage>
        )}
        <Button
          variant="outline"
          disabled={sending}
          focusableWhenDisabled
          className="h-12 w-full border-input bg-card rounded-xl text-base aria-disabled:opacity-50"
          onClick={() => void handleLogOut()}
        >
          {sending ? "Logging out…" : "Log out"}
        </Button>
      </footer>
    </>
  );
}
