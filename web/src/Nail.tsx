// One polished nail, drawn in a 32 by 72 box.
export function Nail({ color }: { color: string }) {
  return (
    <>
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
    </>
  );
}
