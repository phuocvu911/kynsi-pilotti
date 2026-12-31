// The id of a row's three dots, to give them the focus again.
export const dotsId = (of: "cost" | "worker", id: string | number) => `${of}-actions-${id}`;
