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
    <svg viewBox="0 0 192 98" aria-hidden="true" className="h-24 w-auto">
      {nails.map(({ top, color }, index) => (
        <g key={color} transform={`translate(${index * 40} ${top})`}>
          <path
            d="M6 6 Q6.4 1 11 1 H21 Q25.6 1 26 6 L30 50 C31.2 65 26 70 16 70 C6 70 0.8 65 2 50 Z"
            fill={color}
          />
          <path
            d="M10.5 11 L7.8 42"
            fill="none"
            stroke="white"
            strokeOpacity="0.55"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  );
}
