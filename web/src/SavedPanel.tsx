import type { ReactNode } from "react";

// Says that something was saved, in a cheerful way, or removed, plainly. SavedPopup shows it.
export function SavedPanel({
  title,
  plain,
  children,
}: {
  title: string;
  plain?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex h-fit w-[min(24rem,100%)] flex-col items-center gap-1 rounded-2xl border bg-secondary px-[16px] py-4 text-center font-medium text-secondary-foreground shadow-xl motion-safe:animate-pop-in">
      {!plain && <PolishBottle />}
      <p className="font-heading text-[length:min(1.25rem,7vw)] font-semibold text-balance text-foreground">
        {title}
      </p>
      <p className="max-w-full wrap-anywhere">{children}</p>
    </div>
  );
}

const sparkles = [
  { x: 47, y: 12, size: 8, color: "var(--nail-2)" },
  { x: 8, y: 22, size: 6, color: "var(--nail-5)" },
  { x: 50, y: 37, size: 4.5, color: "var(--nail-5)" },
  { x: 7, y: 43, size: 3.5, color: "var(--nail-2)" },
];

// A bottle of nail polish with a heart on it, among sparkles.
function PolishBottle() {
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true" className="size-14 shrink-0">
      <ellipse cx="28" cy="53.5" rx="17" ry="2.5" fill="var(--nail-1)" opacity="0.6" />
      {/* Tipped a little, for charm. */}
      <g transform="rotate(-8 28 40)">
        {/* The cap, a little narrower at its round top. */}
        <path d="M22.5 21 L23.5 6 Q23.8 2 28 2 Q32.2 2 32.5 6 L33.5 21 Z" fill="var(--nail-4)" />
        <path
          d="M26.2 7 L25.8 17"
          stroke="white"
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect x="21" y="20.5" width="14" height="5" rx="2" fill="var(--nail-2)" />
        <path
          d="M22 25 H34 C40 25.5 44 30 44 36 V43 C44 49.5 40 53 34 53 H22 C16 53 12 49.5 12 43 V36 C12 30 16 25.5 22 25 Z"
          fill="var(--nail-3)"
        />
        <path
          d="M28 47 C22.3 43.3 19.8 40.6 19.8 37.5 C19.8 35 21.6 33.2 24 33.2 C25.7 33.2 27.2 34.2 28 35.7 C28.8 34.2 30.3 33.2 32 33.2 C34.4 33.2 36.2 35 36.2 37.5 C36.2 40.6 33.7 43.3 28 47 Z"
          fill="white"
        />
        <path
          d="M16.5 40 V36 Q16.8 30.8 21.5 29"
          fill="none"
          stroke="white"
          strokeOpacity="0.55"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
      {sparkles.map(({ x, y, size, color }) => (
        <path
          key={`${x} ${y}`}
          // Four points with curved sides.
          d={`M${x} ${y - size} Q${x} ${y} ${x + size} ${y} Q${x} ${y} ${x} ${y + size} Q${x} ${y} ${x - size} ${y} Q${x} ${y} ${x} ${y - size} Z`}
          fill={color}
          className="origin-center [transform-box:fill-box] motion-safe:animate-twinkle"
        />
      ))}
    </svg>
  );
}
