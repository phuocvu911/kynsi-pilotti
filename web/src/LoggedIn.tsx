import {
  Archive as ArchiveIcon,
  Boxes,
  ChartPie,
  Euro,
  PackageMinus,
  Percent,
  ReceiptText,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { logOut } from "@/api";
import { Costs } from "@/Costs";
import { ErrorMessage } from "@/ErrorMessage";
import { Inventory } from "@/Inventory";
import { LowStock } from "@/LowStock";
import { Archive } from "@/Archive";
import { cn } from "@/lib/utils";
import { More } from "@/More";
import { Profile } from "@/Profile";
import { Profit } from "@/Profit";
import { Rent } from "@/Rent";
import { Sales } from "@/Sales";
import { Split } from "@/Split";
import { Suppliers } from "@/Suppliers";
import { ThemeChooser } from "@/ThemeChooser";
import { clearCounts, holdCounts, logOutAfterEverything, releaseCounts } from "@/useCounts";
import { Vat } from "@/Vat";
import { Workers } from "@/Workers";

// The address holds the open screen, so that reloading and the back button work.
// Each screen names the tab that stays marked while it is open. A link may name a month after the
// screen, as in #workers/2026-11.
const screens = {
  "#sales": { tab: "#sales", Screen: Sales },
  "#split": { tab: "#split", Screen: Split, wide: true },
  "#costs": { tab: "#costs", Screen: Costs },
  "#profit": { tab: "#profit", Screen: Profit, wide: true },
  "#more": { tab: "#more", Screen: More },
  "#rent": { tab: "#more", Screen: Rent, wide: true },
  "#vat": { tab: "#more", Screen: Vat },
  "#workers": { tab: "#more", Screen: Workers, wide: true },
  "#inventory": { tab: "#more", Screen: Inventory, wide: true },
  "#low-stock": { tab: "#more", Screen: LowStock, wide: true },
  "#suppliers": { tab: "#more", Screen: Suppliers, wide: true },
  "#archive": { tab: "#more", Screen: Archive },
};

// The phone's tabs and the wide screen's sidebar. A phone has More in place of the screens that
// only the sidebar lists.
const links = [
  { hash: "#sales", label: "Sales", Icon: Euro },
  { hash: "#split", label: "Split", Icon: ChartPie },
  { hash: "#costs", label: "Costs", Icon: Wallet },
  { hash: "#profit", label: "Profit", Icon: TrendingUp },
  { hash: "#more", label: "More", only: "phone" },
  { hash: "#rent", label: "Rent", Icon: ReceiptText, only: "wide" },
  { hash: "#vat", label: "VAT", Icon: Percent, only: "wide" },
  { hash: "#workers", label: "Workers", Icon: Users, only: "wide" },
  { hash: "#inventory", label: "Inventory", Icon: Boxes, only: "wide" },
  { hash: "#low-stock", label: "Low stock", Icon: PackageMinus, only: "wide" },
  { hash: "#suppliers", label: "Suppliers", Icon: Truck, only: "wide" },
  { hash: "#archive", label: "Archive", Icon: ArchiveIcon, only: "wide" },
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
  // Its cards sit side by side where there is room.
  const wide = "wide" in screens[screen];
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // A failed log out has been said once the owner opens another screen.
  const [openScreen, setOpenScreen] = useState(current);
  if (openScreen !== current) {
    setOpenScreen(current);
    setFailed(false);
  }

  async function handleLogOut() {
    if (!confirmLeaving()) return;
    setSending(true);
    setFailed(false);
    // A count that waits for more taps must not be sent once the owner has chosen to leave it.
    holdCounts();
    // What is on its way, a removal that waits too, would be refused after the login has ended, so
    // it is answered first. A list loaded meanwhile waits for the log out, or it would miss the
    // counts that are sent if this fails.
    if ((await logOutAfterEverything(logOut)) === "ok") {
      clearCounts();
      onLoggedOut();
      return;
    }
    releaseCounts();
    setSending(false);
    setFailed(true);
  }

  // On More on a phone, and in the sidebar in a wide window. Only one is on the page at a time.
  const profile = (
    <Profile email={email} loggingOut={sending} onLogOut={() => void handleLogOut()} />
  );

  return (
    <div className="lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-12">
      {/* Scrolls by itself in a short window. The padding keeps focus rings from being cut. */}
      <div className="lg:sticky lg:top-0 lg:-mx-1.5 lg:-my-4 lg:max-h-svh lg:overflow-y-auto lg:px-1.5 lg:py-4">
        <p className="mb-5 hidden px-3 font-heading text-2xl font-semibold lg:block">
          Kynsi Pilotti
        </p>
        {/* With large text the tabs wrap to a second row. */}
        <nav
          aria-label="Screens"
          className="mb-8 flex flex-wrap gap-1 rounded-2xl bg-secondary p-1 lg:mb-0 lg:flex-col lg:flex-nowrap lg:rounded-none lg:bg-transparent lg:p-0"
        >
          {links.map(({ hash, label, Icon, only }) => (
            <Fragment key={hash}>
              {hash === "#rent" && <hr aria-hidden="true" className="my-2 hidden lg:block" />}
              <a
                href={hash}
                aria-current={hash === screen ? "page" : hash === currentTab ? "true" : undefined}
                className={cn(
                  "group flex min-h-11 min-w-11 flex-auto items-center justify-center rounded-xl px-1 font-medium text-secondary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/80 lg:flex-none lg:justify-start lg:gap-3 lg:px-3 lg:not-aria-[current]:hover:bg-secondary",
                  // A phone does not show these, so there they must not look open.
                  only === "wide"
                    ? "hidden lg:flex lg:aria-[current]:bg-card lg:aria-[current]:shadow-sm"
                    : "aria-[current]:bg-card aria-[current]:shadow-sm",
                  only === "phone" && "lg:hidden",
                )}
              >
                {Icon && (
                  <Icon
                    aria-hidden="true"
                    className="hidden size-5 shrink-0 group-aria-[current]:text-primary lg:block"
                  />
                )}
                {label}
              </a>
            </Fragment>
          ))}
        </nav>
        {/* More has its own, and of two on one page only one would show a new choice. */}
        {screen !== "#more" && (
          <div className="mt-4 hidden lg:flex lg:flex-col lg:gap-3">
            <ThemeChooser />
            {profile}
          </div>
        )}
      </div>
      <div className={cn("min-w-0 lg:max-w-xl", wide && "xl:max-w-none")}>
        {/* Stays at the top of the window, as the profile may be out of sight. The backgrounds keep
            what scrolls under it from showing through. */}
        <div className="sticky top-[max(0.5rem,env(safe-area-inset-top))] z-10">
          {/* A phone has the profile on More only, so other screens say it here. A wide window has
              it in the sidebar. The live region stays on the page while empty, or screen readers
              miss what comes into it. */}
          <div aria-live="polite" className="lg:hidden">
            {sending && screen !== "#more" && (
              <p role="status" className="mb-4 rounded-xl border bg-card px-4 py-3 font-medium">
                Logging out…
              </p>
            )}
          </div>
          {failed && (
            <div className="mb-4 rounded-xl bg-background">
              <ErrorMessage>Could not confirm that you are logged out. Try again.</ErrorMessage>
            </div>
          )}
        </div>
        {/* Nothing can be typed that logging out would lose. Nothing can be typed on More, and its
            profile says that it is logging out. */}
        <div inert={sending && screen !== "#more"}>
          {/* A new one for another address, so that a tab does not keep the month a link named. */}
          <Screen
            key={current}
            focusOnOpen={focusOnOpen || moved}
            confirmLeaving={confirmLeaving}
            onUnsavedChange={onUnsavedChange}
            onLoginEnded={onLoginEnded}
            profile={profile}
          />
        </div>
      </div>
    </div>
  );
}
