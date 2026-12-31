import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { dialogClass } from "@/lib/styles";

// A form that changes something, in a window over the page.
export function FormDialog({
  title,
  busy,
  onClose,
  returnFocus,
  closeLabel = "Cancel",
  children,
}: {
  // What is changed.
  title: string;
  // Something is on its way, so the window stays.
  busy: boolean;
  // The button below the form, or Escape. It may ask first, and keep the window.
  onClose: () => void;
  // What opened the window, to have the focus again when it goes.
  returnFocus: () => HTMLElement | null;
  // "Close" where the window stays after a save.
  closeLabel?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const latestReturnFocus = useRef(returnFocus);
  useLayoutEffect(() => {
    latestReturnFocus.current = returnFocus;
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input, select, textarea")?.focus();
    return () => {
      // While it is open, nothing else on the page can have the focus.
      dialog.close();
      latestReturnFocus.current()?.focus();
    };
  }, []);

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // A browser closes a window at the second Escape whatever the first one was told, so Escape
      // never reaches it.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        close();
      }}
      // The phone's own way of closing, such as its back button.
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // It has closed all the same, with what was typed still in it.
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
      }}
      className={dialogClass}
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} className="text-lg font-semibold wrap-anywhere">
          {title}
        </h2>
        {children}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          focusableWhenDisabled
          className="h-12 w-full shrink-0 rounded-xl border-input bg-card text-base aria-disabled:opacity-50"
          onClick={close}
        >
          {closeLabel}
        </Button>
      </div>
    </dialog>
  );
}
