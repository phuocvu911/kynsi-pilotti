import { useState } from "react";
import { logOut } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Workers } from "@/Workers";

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
      <Workers focusOnOpen={focusOnOpen} onLoginEnded={onLoginEnded} />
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
