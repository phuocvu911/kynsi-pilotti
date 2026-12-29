// Any whitespace becomes a plain space, the only kind the server takes.
export const cleanName = (typed: string) => typed.replaceAll(/\s/g, " ").trim();
