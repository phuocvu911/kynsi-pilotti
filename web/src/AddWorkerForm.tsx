import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { addWorker, type WorkerKind } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cardClass, inputClass } from "@/lib/styles";

const kindOptions: { kind: WorkerKind; label: string; hint: string }[] = [
  { kind: "employee", label: "Employee", hint: "Gets a share of their sales" },
  { kind: "chair_renter", label: "Chair renter", hint: "Pays the salon rent" },
];

const errorMessages = {
  invalid: () => "Enter a name of 1 to 100 characters.",
  nameTaken: (name: string) =>
    `There is already a worker called ${name}. Add an initial to tell them apart.`,
  failed: () => "Could not add the worker. Check your connection, or try again in a moment.",
};

// Any whitespace becomes a plain space, the only kind the server takes.
const cleanName = (typed: string) => typed.replaceAll(/\s/g, " ").trim();

export function AddWorkerForm({
  onAdded,
  onUnsavedChange,
  onLoginEnded,
}: {
  onAdded: () => void;
  onUnsavedChange: (unsaved: boolean) => void;
  onLoginEnded: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ reason: keyof typeof errorMessages; name: string } | null>(
    null,
  );
  const [added, setAdded] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const unsaved = sending || cleanName(typed) !== "";

  useEffect(() => {
    onUnsavedChange(unsaved);
    return () => onUnsavedChange(false);
  }, [unsaved, onUnsavedChange]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = cleanName(fields.get("name") as string);
    setSending(true);
    setError(null);
    setAdded(null);

    const result = await addWorker(name, fields.get("kind") as WorkerKind);
    // The owner has logged out meanwhile.
    if (!form.isConnected) return;
    if (result === "loggedOut") {
      onLoginEnded();
      return;
    }
    setSending(false);
    if (result === "ok") {
      // Keeps the next name if the owner has already started typing it.
      if (cleanName(nameRef.current?.value ?? "") === name) {
        form.reset();
        setTyped("");
      }
      setAdded(name);
      onAdded();
      return;
    }
    setError({ reason: result, name });
    if (result !== "failed") nameRef.current?.focus();
  }

  const nameIsWrong = error !== null && error.reason !== "failed";
  return (
    <form className={cardClass} onSubmit={(event) => void handleSubmit(event)}>
      <h2 className="font-heading text-2xl font-semibold">Add a worker</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor="worker-name" className="text-base">
          Name
        </Label>
        <Input
          ref={nameRef}
          id="worker-name"
          name="name"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={100}
          required
          aria-invalid={nameIsWrong}
          aria-describedby={error ? "add-worker-error" : undefined}
          className={inputClass}
        />
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 font-medium">Works as</legend>
        {kindOptions.map(({ kind, label, hint }) => (
          <label
            key={kind}
            className="flex min-h-14 cursor-pointer items-center gap-3.5 rounded-xl border border-input px-3.5 py-2.5 has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/80"
          >
            <input
              type="radio"
              name="kind"
              value={kind}
              required
              className="size-5 shrink-0 accent-primary outline-none"
            />
            <span className="flex flex-col">
              <span className="font-medium">{label}</span>{" "}
              <span className="text-sm text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {error && (
        <ErrorMessage id="add-worker-error">{errorMessages[error.reason](error.name)}</ErrorMessage>
      )}
      <Button
        type="submit"
        disabled={sending}
        focusableWhenDisabled
        className="h-12 w-full rounded-xl text-base aria-disabled:opacity-50"
      >
        {sending ? "Adding…" : "Add worker"}
      </Button>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="text-center font-medium wrap-anywhere empty:-mt-5">
        {added && `${added} is added.`}
      </p>
    </form>
  );
}
