import { useCallback, useEffect, useRef, useState } from "react";
import { logOut } from "@/api";
import { Costs } from "@/Costs";
import { ErrorMessage } from "@/ErrorMessage";
import { Inventory } from "@/Inventory";
import { Archive } from "@/Archive";
import { Button } from "@/components/ui/button";
import { More } from "@/More";
import { Profit } from "@/Profit";
import { Rent } from "@/Rent";
import { Sales } from "@/Sales";
import { Split } from "@/Split";
import { clearCounts, holdCounts, releaseCounts, track } from "@/useCounts";
import { Vat } from "@/Vat";
import { Workers } from "@/Workers";

// The address holds the open screen, so that reloading and the back button work.
// Each screen names the tab that stays marked while it is open. A link may name a month after the
// screen, as in #workers/2026-11.
const screens = {
  "#sales": { tab: "#sales", Screen: Sales },
  "#split": { tab: "#split", Screen: Split },
  "#costs": { tab: "#costs", Screen: Costs },
  "#profit": { tab: "#profit", Screen: Profit },
  "#more": { tab: "#more", Screen: More },
  "#rent": { tab: "#more", Screen: Rent },
  "#vat": { tab: "#more", Screen: Vat },
  "#workers": { tab: "#more", Screen: Workers },
  "#inventory": { tab: "#more", Screen: Inventory },
  "#archive": { tab: "#more", Screen: Archive },
};

const tabs = [
  { hash: "#sales", label: "Sales" },
  { hash: "#split", label: "Split" },
  { hash: "#costs", label: "Costs" },
  { hash: "#profit", label: "Profit" },
  { hash: "#more", label: "More" },
];

type ScreenHash = keyof typeof screens;

const screenOf = (address: string) => address.split("/")[0] as ScreenHash;

function screenInAddress(): string {
  return Object.hasOwn(screens, screenOf(location.hash)) ? location.hash : "#sales";
}

// Asks before anything typed but not saved is lost.
function useUnsaved() {
  // What to ask, or nothing when there is nothing to lose.
  const question = useRef<string | null>(null);
  useEffect(() => {
    // For reloading and closing the page. The browser asks in its own words.
    const warn = (event: BeforeUnloadEvent) => {
      if (question.current !== null) event.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);
  return {
    onUnsavedChange: useCallback(
      (unsaved: boolean, ask = "What you typed is not saved. Leave without saving it?") => {
        question.current = unsaved ? ask : null;
      },
      [],
    ),
    confirmLeaving: useCallback(() => question.current === null || confirm(question.current), []),
  };
}

function useScreen(confirmLeaving: () => boolean) {
  const [{ current, moved }, setScreen] = useState(() => ({
    current: screenInAddress(),
    moved: false,
  }));
  useEffect(() => {
    const update = () => {
      const next = screenInAddress();
      if (next === current) return;
      if (confirmLeaving()) setScreen({ current: next, moved: true });
      else location.hash = current;
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, [current, confirmLeaving]);
  return { current, moved };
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
  const { onUnsavedChange, confirmLeaving } = useUnsaved();
  const { current, moved } = useScreen(confirmLeaving);
  const screen = screenOf(current);
  const { Screen, tab: currentTab } = screens[screen];
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleLogOut() {
    if (!confirmLeaving()) return;
    setSending(true);
    setFailed(false);
    // A count that waits for more taps must not be sent once the owner has chosen to leave it.
    holdCounts();
    // A list loaded meanwhile waits, or it would miss the counts that are sent if this fails.
    if ((await track(logOut())) === "ok") {
      clearCounts();
      onLoggedOut();
      return;
    }
    releaseCounts();
    setSending(false);
    setFailed(true);
  }

  return (
    <>
      {/* With large text the tabs wrap to a second row. */}
      <nav aria-label="Screens" className="mb-8 flex flex-wrap gap-1 rounded-2xl bg-secondary p-1">
        {tabs.map(({ hash, label }) => (
          <a
            key={hash}
            href={hash}
            aria-current={hash !== currentTab ? undefined : hash === screen ? "page" : "true"}
            className="flex min-h-11 min-w-11 flex-auto items-center px-1 justify-center rounded-xl font-medium text-secondary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/80 aria-[current]:bg-card aria-[current]:shadow-sm"
          >
            {label}
          </a>
        ))}
      </nav>
      {/* Nothing can be typed that logging out would lose. */}
      <div inert={sending}>
        {/* A new one for another address, so that a tab does not keep the month a link named. */}
        <Screen
          key={current}
          focusOnOpen={focusOnOpen || moved}
          confirmLeaving={confirmLeaving}
          onUnsavedChange={onUnsavedChange}
          onLoginEnded={onLoginEnded}
        />
      </div>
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
