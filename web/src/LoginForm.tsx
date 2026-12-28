import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { logIn } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cardClass } from "@/lib/styles";

const errorMessages = {
  wrongCredentials: "Wrong email or password.",
  failed: "Could not log in right now. Check your connection, or try again in a moment.",
};

// md:text-base undoes shadcn's smaller desktop text: under 16px iOS zooms on focus.
const inputClass =
  "h-12 rounded-xl bg-card px-3.5 aria-invalid:not-focus-visible:ring-0 aria-invalid:focus-visible:ring-destructive/45 md:text-base";

export function LoginForm({
  notice,
  onLoggedIn,
}: {
  notice: string | null;
  onLoggedIn: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<keyof typeof errorMessages | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // Moves screen readers to the reason the form is showing.
  useEffect(() => noticeRef.current?.focus(), []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    setSending(true);
    setShowPassword(false);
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
    <form className={cardClass} onSubmit={(event) => void handleSubmit(event)}>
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
          aria-invalid={error === "wrongCredentials"}
          aria-describedby={error ? "login-error" : undefined}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password" className="text-base">
          Password
        </Label>
        <div className="relative">
          <Input
            ref={passwordRef}
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            required
            aria-invalid={error === "wrongCredentials"}
            aria-describedby={error ? "login-error" : undefined}
            className={`${inputClass} pr-13`}
          />
          <button
            type="button"
            aria-label="Show password"
            aria-pressed={showPassword}
            onClick={() => setShowPassword((shown) => !shown)}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/80"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" className="size-5" />
            ) : (
              <Eye aria-hidden="true" className="size-5" />
            )}
          </button>
        </div>
      </div>
      {error && <ErrorMessage id="login-error">{errorMessages[error]}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Logging in…" : "Log in"}
      </Button>
    </form>
  );
}
