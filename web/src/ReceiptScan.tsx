import { Camera } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { scanReceipt, type ReceiptValues } from "@/api";
import { ErrorMessage } from "@/ErrorMessage";
import { Button } from "@/components/ui/button";
import { shrinkPhoto } from "@/lib/photo";

const unusable = "This file can’t be used. Choose a photo of a receipt.";
const errorTexts = {
  unusable,
  unreadable: "Could not read the receipt. Try a sharper photo, or fill in the cost yourself.",
  notSetUp: "Receipts can’t be scanned yet. Fill in the cost yourself.",
  failed: "Could not scan the receipt right now. Try again, or fill in the cost yourself.",
};

// What the last scan came to.
export type ScanOutcome = { message?: string; error?: string };

// Fills in a new cost from a photo of its receipt.
export function ReceiptScan({
  formId,
  outcome,
  onOutcomeChange,
  onRead,
  onLoginEnded,
}: {
  formId: string;
  outcome: ScanOutcome;
  onOutcomeChange: (outcome: ScanOutcome) => void;
  // Fills in the form, and says what became of it.
  onRead: (values: ReceiptValues) => string;
  onLoginEnded: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleChoice(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // So that the same photo can be chosen again.
    event.target.value = "";
    if (!file) return;
    // Back from the file picker.
    buttonRef.current?.focus();
    onOutcomeChange({});
    const photo = await shrinkPhoto(file).catch(() => null);
    if (!photo) return onOutcomeChange({ error: unusable });
    const result = await scanReceipt(photo, new AbortController().signal);
    if (result === "loggedOut") return onLoginEnded();
    if (typeof result === "string") onOutcomeChange({ error: errorTexts[result] });
    else onOutcomeChange({ message: onRead(result) });
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        aria-describedby={`${formId}-scan-note`}
        className="h-auto min-h-12 w-full gap-2 rounded-xl border-input bg-card py-2 text-base whitespace-normal"
        onClick={() => inputRef.current?.click()}
      >
        <Camera aria-hidden="true" className="size-5" />
        Scan a receipt
      </Button>
      <p id={`${formId}-scan-note`} className="text-sm text-muted-foreground">
        Fills in the form from a photo, which is sent to Featherless AI to be read.
      </p>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="font-medium empty:-mt-2">
        {outcome.message}
      </p>
      {outcome.error && <ErrorMessage>{outcome.error}</ErrorMessage>}
      {/* The button opens it. Without capture, a phone offers both its camera and its photos. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label="Photo of the receipt"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => void handleChoice(event)}
      />
    </div>
  );
}
