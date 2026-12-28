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
    <h1 ref={ref} tabIndex={-1} className="mb-5 font-heading text-4xl font-semibold outline-none">
      {children}
    </h1>
  );
}
