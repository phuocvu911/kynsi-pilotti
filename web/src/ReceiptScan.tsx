import { Camera } from "lucide-react";
import { useEffect, useRef, type ChangeEvent } from "react";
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

// Whether a scan is on its way, or what the last one came to.
export type ScanState = { scanning?: boolean; message?: string; error?: string };

// Fills in a new cost from a photo of its receipt.
export function ReceiptScan({
  formId,
  state: { scanning, message, error },
  disabled,
  onStateChange,
  onRead,
  onLoginEnded,
}: {
  formId: string;
  state: ScanState;
  // No new scan can be started.
  disabled: boolean;
  onStateChange: (state: ScanState) => void;
  // Fills in the form, and says what became of it.
  onRead: (values: ReceiptValues) => string;
  onLoginEnded: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // The scan that is on its way. One that was stopped or left behind has nothing more to say.
  const current = useRef<AbortController>(null);

  // The form went away.
  useEffect(() => () => current.current?.abort(), []);

  async function handleChoice(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // So that the same photo can be chosen again.
    event.target.value = "";
    if (!file) return;
    // Back from the file picker.
    buttonRef.current?.focus();
    current.current?.abort();
    const scan = (current.current = new AbortController());
    onStateChange({ scanning: true });
    const photo = await shrinkPhoto(file).catch(() => null);
    if (scan.signal.aborted) return;
    if (!photo) return onStateChange({ error: unusable });
    const result = await scanReceipt(photo, scan.signal);
    if (scan.signal.aborted) return;
    if (result === "loggedOut") return onLoginEnded();
    if (typeof result === "string") onStateChange({ error: errorTexts[result] });
    else onStateChange({ message: onRead(result) });
  }

  function handleClick() {
    if (!scanning) return inputRef.current?.click();
    current.current?.abort();
    onStateChange({});
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        aria-describedby={`${formId}-scan-note`}
        disabled={disabled}
        focusableWhenDisabled
        className="h-auto min-h-12 w-full gap-2 rounded-xl border-input bg-card py-2 text-base whitespace-normal aria-disabled:opacity-50"
        onClick={handleClick}
      >
        {!scanning && <Camera aria-hidden="true" className="size-5" />}
        {scanning ? "Stop" : "Scan a receipt"}
      </Button>
      <p id={`${formId}-scan-note`} className="text-sm text-muted-foreground">
        Fills in the form from a photo, which is sent to Featherless AI to be read.
      </p>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="font-medium empty:-mt-2">
        {scanning ? "Reading the receipt… This can take about a minute." : message}
      </p>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {/* The button opens it. Hidden also from screen readers, which would offer it as a second
          button. Without capture, a phone offers both its camera and its photos. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label="Photo of the receipt"
        disabled={disabled}
        className="hidden"
        onChange={(event) => void handleChoice(event)}
      />
    </div>
  );
}
