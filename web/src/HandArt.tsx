// Five polished nails in an arch, like the fingers of a hand: where each starts, how wide it is.
const nails = [
  { x: 133, top: 377, width: 77, color: "var(--nail-2)" },
  { x: 229, top: 314, width: 83, color: "var(--nail-1)" },
  { x: 331, top: 273, width: 88, color: "var(--nail-4)" },
  { x: 438, top: 314, width: 83, color: "var(--nail-3)" },
  { x: 540, top: 391, width: 71, color: "var(--background)" },
];

const baseline = 583;
const corner = 20;

// Round at the top, and slightly at the bottom.
function nail(x: number, top: number, width: number) {
  const tip = width / 2;
  return `M${x} ${top + tip} a${tip} ${tip} 0 0 1 ${width} 0 V${baseline - corner} a${corner} ${corner} 0 0 1 ${-corner} ${corner} H${x + corner} a${corner} ${corner} 0 0 1 ${-corner} ${-corner} Z`;
}

export function HandArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 745 660" aria-hidden="true" className={className}>
      <path
        d="M47.5 325 a325 325 0 0 1 650 0 V622 a38 38 0 0 1 -38 38 H85.5 a38 38 0 0 1 -38 -38 Z"
        fill="var(--arch)"
      />
      {/* They rise in once, one after another. */}
      {nails.map(({ x, top, width, color }, index) => (
        <path
          key={x}
          d={nail(x, top, width)}
          fill={color}
          className="motion-safe:animate-in motion-safe:duration-500 motion-safe:fill-mode-backwards motion-safe:fade-in motion-safe:slide-in-from-bottom-6"
          style={{ animationDelay: `${index * 70}ms` }}
        />
      ))}
    </svg>
  );
}
