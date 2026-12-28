import { useEffect, useRef, useState } from "react";
import { logOut } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";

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
    <div className={cardClass}>
      <p ref={emailRef} tabIndex={-1} className="flex flex-col gap-1 outline-none">
        <span className="text-sm text-muted-foreground">Logged in as</span>{" "}
        <span className="text-lg font-medium wrap-anywhere">{email}</span>
      </p>
      {failed && <ErrorMessage>Could not confirm that you are logged out. Try again.</ErrorMessage>}
      <Button
        variant="outline"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full border-input bg-card rounded-xl text-base aria-disabled:opacity-50"
        onClick={() => void handleLogOut()}
      >
        {sending ? "Logging out…" : "Log out"}
      </Button>
    </div>
  );
}
