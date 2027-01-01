import { useEffect, useState, type ReactNode, type Ref } from "react";
import { SavedPanel } from "@/SavedPanel";

// How long the pop-up is on the screen, in milliseconds.
const shownFor = 1000;

// Plain leaves out the bottle and sparkles: a removal is nothing to celebrate.
export type Saved = { title: string; text: ReactNode; plain?: boolean };

// Confirms a save or a removal in the middle of the screen for a moment. A new message object shows it again.
// The screen always renders it, and takes neither part of it space in a card.
export function SavedPopup({
  message,
  ref,
}: {
  message: Saved | null;
  // To give the message the focus when what had it is gone.
  ref?: Ref<HTMLDivElement>;
}) {
  // The message whose time is up.
  const [over, setOver] = useState<Saved | null>(null);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setOver(message), shownFor);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <>
      {/* For screen readers. It stays after the pop-up has gone, so that it can be read to the end,
          and is on the page while empty, or they miss it. */}
      <div ref={ref} role="status" tabIndex={-1} className="sr-only outline-none">
        {message && (
          <>
            <p>{message.title}</p>
            <p>{message.text}</p>
          </>
        )}
      </div>
      {/* For the eyes. It dims the page as much as a window does. There is nothing to press, and
          taps go through to the page. */}
      {message && message !== over && (
        <div
          aria-hidden="true"
          data-testid="saved-popup"
          // Too tall for the screen, it keeps its top in view.
          className="pointer-events-none fixed inset-0 z-50 flex items-center-safe justify-center bg-black/50 p-[16px]"
        >
          <SavedPanel title={message.title} plain={message.plain}>
            {message.text}
          </SavedPanel>
        </div>
      )}
    </>
  );
}
