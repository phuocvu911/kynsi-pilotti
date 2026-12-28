import { useEffect, useRef, useState } from "react";
import { logOut } from "@/api";
import { Button } from "@/components/ui/button";

export function LoggedIn({
  email,
  focusOnOpen,
  onLoggedOut,
}: {
  email: string;
  focusOnOpen: boolean;
  onLoggedOut: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const emailRef = useRef<HTMLParagraphElement>(null);

  // Moves screen readers to the new view after logging in.
  useEffect(() => {
    if (focusOnOpen) emailRef.current?.focus();
  }, [focusOnOpen]);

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
    <div className="flex flex-col gap-5">
      <p ref={emailRef} tabIndex={-1} className="text-lg wrap-anywhere outline-none">
        Logged in as {email}
      </p>
      {failed && (
        <p role="alert" className="font-medium text-destructive">
          Could not confirm that you are logged out. Try again.
        </p>
      )}
      <Button
        variant="outline"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full text-base aria-disabled:opacity-50"
        onClick={() => void handleLogOut()}
      >
        {sending ? "Logging out…" : "Log out"}
      </Button>
    </div>
  );
}
