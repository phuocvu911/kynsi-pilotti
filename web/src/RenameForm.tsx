import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { renameWorker, type Worker } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cleanName } from "@/lib/name";
import { inputClass } from "@/lib/styles";

const errorMessages = {
  invalid: () => "Not saved. Enter a name of 1 to 100 characters.",
  nameTaken: (name: string) =>
    `Not saved. There is already a worker called ${name}. Add an initial to tell them apart.`,
  failed: () =>
    "Could not confirm that the name is changed. Check your connection, then save again.",
};

export function RenameForm({
  worker: { id, name },
  onRenamed,
  onCancel,
  onSent,
  onUnsavedChange,
  onLoginEnded,
}: {
  worker: Worker;
  // Also when the list shows that a try without an answer arrived.
  onRenamed: (before: string, name: string) => void;
  onCancel: () => void;
  // The server may have changed the name, also when its answer got lost.
  onSent: () => void;
  onUnsavedChange: (unsaved: boolean) => void;
  onLoginEnded: () => void;
}) {
  // The name when the form opened, to see whether the list has changed since.
  const [before] = useState(name);
  const [typed, setTyped] = useState(name);
  const [sent, setSent] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ reason: keyof typeof errorMessages; name: string } | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const unsaved = sending || cleanName(typed) !== name;

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  useEffect(() => inputRef.current?.focus(), []);

  // The answer got lost, but the list shows that the new name arrived.
  const arrived = !sending && sent !== null && sent !== before && name === sent;
  useEffect(() => {
    if (arrived) onRenamed(before, name);
  }, [arrived, before, name, onRenamed]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const next = cleanName(typed);
    if (next === name) {
      onCancel();
      return;
    }
    const form = event.currentTarget;
    setSending(true);
    setError(null);
    setSent(next);
    const result = await renameWorker(id, next);
    // The owner has left the screen meanwhile.
    if (!form.isConnected) return;
    setSending(false);
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    if (result === "ok") onRenamed(before, next);
    else {
      setError({ reason: result, name: next });
      if (result !== "failed") inputRef.current?.focus();
    }
    onSent();
  }

  const errorId = `rename-error-${id}`;
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`rename-${id}`}>New name</Label>
        <Input
          ref={inputRef}
          id={`rename-${id}`}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          readOnly={sending}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={100}
          required
          aria-invalid={error !== null && error.reason !== "failed"}
          aria-describedby={error ? errorId : undefined}
          className={inputClass}
        />
      </div>
      {error && <ErrorMessage id={errorId}>{errorMessages[error.reason](error.name)}</ErrorMessage>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={sending}
          focusableWhenDisabled
          className="h-12 flex-1 rounded-xl border-input bg-card text-base aria-disabled:opacity-50"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={sending}
          focusableWhenDisabled
          className="h-12 flex-1 rounded-xl text-base aria-disabled:opacity-50"
        >
          {sending ? "Saving…" : "Save name"}
        </Button>
      </div>
    </form>
  );
}
