import { Camera } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { scanReceipt, type ReceiptValues } from "@/api";
import { Button } from "@/components/ui/button";
import { shrinkPhoto } from "@/lib/photo";

// Fills in a new cost from a photo of its receipt.
export function ReceiptScan({
  formId,
  message,
  onStart,
  onRead,
}: {
  formId: string;
  // What the last scan came to.
  message: string;
  onStart: () => void;
  onRead: (values: ReceiptValues) => void;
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
    onStart();
    const result = await scanReceipt(await shrinkPhoto(file), new AbortController().signal);
    if (typeof result === "object") onRead(result);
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
        {message}
      </p>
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
