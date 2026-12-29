// Any whitespace becomes a plain space, the only kind the server takes.
export const cleanName = (typed: string) => typed.replaceAll(/\s/g, " ").trim();

// A removed worker's name can be given to someone new, so the old one is marked.
export const nameOf = ({ name, lastDay }: { name: string; lastDay?: string }) =>
  lastDay ? `${name} (removed)` : name;
