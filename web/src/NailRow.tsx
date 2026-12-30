import { Nail } from "@/Nail";

// Five polished nails, set at the heights of a hand's fingers.
const nails = [
  { top: 26, color: "var(--nail-1)" },
  { top: 9, color: "var(--nail-2)" },
  { top: 0, color: "var(--nail-3)" },
  { top: 7, color: "var(--nail-4)" },
  { top: 22, color: "var(--nail-5)" },
];

export function NailRow() {
  return (
    <svg viewBox="0 0 192 98" aria-hidden="true" className="h-auto w-47 max-w-full">
      {nails.map(({ top, color }, index) => (
        <g key={color} transform={`translate(${index * 40} ${top})`}>
          <Nail color={color} />
        </g>
      ))}
    </svg>
  );
}
