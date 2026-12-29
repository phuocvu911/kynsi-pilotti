import { useEffect, useRef } from "react";

export function ScreenHeading({
  focusOnOpen,
  children,
}: {
  focusOnOpen: boolean;
  children: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);

  // Moves screen readers to the new screen.
  useEffect(() => {
    if (focusOnOpen) ref.current?.focus();
  }, [focusOnOpen]);

  return (
    // With large text the screen's width limits the size, so that a long word such as Inventory
    // fits. At the usual size it changes nothing.
    <h1
      ref={ref}
      tabIndex={-1}
      className="mb-5 wrap-anywhere font-heading text-[length:min(2.25rem,17vw)]/[calc(2.5/2.25)] font-semibold outline-none"
    >
      {children}
    </h1>
  );
}
