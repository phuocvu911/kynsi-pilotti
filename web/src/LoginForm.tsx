import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { logIn } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const errorMessages = {
  wrongCredentials: "Wrong email or password.",
  failed: "Could not log in right now. Check your connection, or try again in a moment.",
};

// md:text-base undoes shadcn's smaller desktop text: under 16px iOS zooms on focus.
const inputClass = "h-12 bg-card px-3 md:text-base";

export function LoginForm({
  notice,
  onLoggedIn,
}: {
  notice: string | null;
  onLoggedIn: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<keyof typeof errorMessages | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // Moves screen readers to the reason the form is showing.
  useEffect(() => noticeRef.current?.focus(), []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    setSending(true);
    setError(null);

    const result = await logIn(fields.get("email") as string, fields.get("password") as string);
    if (result === "ok") {
      onLoggedIn();
      return;
    }

    setSending(false);
    setError(result);
    if (result === "wrongCredentials" && passwordRef.current) {
      passwordRef.current.value = "";
      passwordRef.current.focus();
    }
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => void handleSubmit(event)}>
      {notice && !error && (
        <p ref={noticeRef} tabIndex={-1} className="outline-none">
          {notice}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className="text-base">
          Email
        </Label>
        <Input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          enterKeyHint="next"
          required
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password" className="text-base">
          Password
        </Label>
        <Input
          ref={passwordRef}
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          enterKeyHint="go"
          required
          className={inputClass}
        />
      </div>
      {error && (
        <p role="alert" className="font-medium text-destructive">
          {errorMessages[error]}
        </p>
      )}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full text-base aria-disabled:opacity-50"
      >
        {sending ? "Logging in…" : "Log in"}
      </Button>
    </form>
  );
}
