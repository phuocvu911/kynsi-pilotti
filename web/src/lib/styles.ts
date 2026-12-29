export const cardClass =
  "flex flex-col gap-5 rounded-3xl bg-card p-[24px] text-card-foreground shadow-[0_1px_2px_rgb(91_17_50/0.06),0_12px_32px_-12px_rgb(91_17_50/0.18)]";

// md:text-base undoes shadcn's smaller desktop text: under 16px iOS zooms on focus.
export const inputClass =
  "h-12 rounded-xl bg-card px-3.5 aria-invalid:not-focus-visible:ring-0 aria-invalid:focus-visible:ring-destructive/45 md:text-base";
