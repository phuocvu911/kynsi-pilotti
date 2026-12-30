import { useRef, useState, type SubmitEvent } from "react";
import { register } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { PasswordInput } from "@/PasswordInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cardClass, inputClass } from "@/lib/styles";

const errorMessages = {
  tooShort: "The password is too short. Use at least 12 characters.",
  tooLong: "The password is too long. Use at most 72 characters; ä and ö count as two.",
  invalid: "Check the email address.",
  failed: "Could not create the login right now. Check your connection, or try again in a moment.",
};

// The API counts bytes, so that is what is counted here.
function lengthError(password: string): "tooShort" | "tooLong" | null {
  const { length } = new TextEncoder().encode(password);
  if (length < 12) return "tooShort";
  return length > 72 ? "tooLong" : null;
}

export function RegisterForm({
  onRegistered,
  onOwnerExists,
}: {
  onRegistered: () => void;
  onOwnerExists: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<keyof typeof errorMessages | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const wrongPassword = error === "tooShort" || error === "tooLong";

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password") as string;
    const wrongLength = lengthError(password);
    if (wrongLength) {
      setError(wrongLength);
      passwordRef.current?.focus();
      return;
    }
    setSending(true);
    setShowPassword(false);
    setError(null);

    const result = await register(fields.get("email") as string, password);
    if (result === "ok") {
      onRegistered();
      return;
    }
    if (result === "ownerExists") {
      onOwnerExists();
      return;
    }

    setSending(false);
    setError(result);
    if (result === "invalid") emailRef.current?.focus();
  }

  return (
    <form className={cardClass} onSubmit={(event) => void handleSubmit(event)}>
      <div className="flex flex-col gap-2">
        <h2 className="font-heading text-2xl font-semibold">Create your login</h2>
        <p className="text-muted-foreground">This is the only login for the salon.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className="text-base">
          Email
        </Label>
        <Input
          ref={emailRef}
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          enterKeyHint="next"
          required
          aria-invalid={error === "invalid"}
          aria-describedby={error === "invalid" ? "register-error" : undefined}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password" className="text-base">
          Password
        </Label>
        <PasswordInput
          ref={passwordRef}
          id="password"
          name="password"
          autoComplete="new-password"
          shown={showPassword}
          onShownChange={setShowPassword}
          aria-invalid={wrongPassword}
          aria-describedby={wrongPassword ? "password-hint register-error" : "password-hint"}
        />
        <p id="password-hint" className="text-sm text-muted-foreground">
          12 to 72 characters. Letters such as ä and ö count as two.
        </p>
      </div>
      {error && <ErrorMessage id="register-error">{errorMessages[error]}</ErrorMessage>}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Creating…" : "Create login"}
      </Button>
    </form>
  );
}
