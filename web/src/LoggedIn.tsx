import { useState } from "react";
import { logOut } from "@/api";
import { Button } from "@/components/ui/button";

export function LoggedIn({ email, onLoggedOut }: { email: string; onLoggedOut: () => void }) {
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
    <div className="flex flex-col gap-5">
      <p className="text-lg wrap-anywhere">{email}</p>
      {failed && (
        <p role="alert" className="font-medium text-destructive">
          Could not log out. You are still logged in. Try again.
        </p>
      )}
      <Button
        variant="outline"
        disabled={sending}
        className="h-12 w-full text-base"
        onClick={() => void handleLogOut()}
      >
        {sending ? "Logging out…" : "Log out"}
      </Button>
    </div>
  );
}
