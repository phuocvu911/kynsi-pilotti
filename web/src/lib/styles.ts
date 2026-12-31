export const cardClass =
  "flex flex-col gap-5 rounded-3xl bg-card p-[24px] text-card-foreground shadow-raised";

// Cards below each other, and from 1280 px beside each other.
export const columnsClass =
  "flex flex-col gap-5 xl:grid xl:grid-cols-[minmax(0,36rem)_minmax(0,22rem)] xl:items-start";

// md:text-base undoes shadcn's smaller desktop text: under 16px iOS zooms on focus.
export const inputClass =
  "h-12 rounded-xl bg-card px-3.5 aria-invalid:not-focus-visible:ring-0 aria-invalid:focus-visible:ring-destructive/45 md:text-base";

// Large text must not push an amount out of its card, as an amount can't wrap. So the screen's
// width limits the size of each one. At the usual text size the limits change nothing.
export const totalClass =
  "ml-auto text-[length:min(1.5rem,7.5vw)]/[calc(2/1.5)] font-semibold whitespace-nowrap tabular-nums";

// For the other amounts, which stay smaller than the total.
export const amountClass = "text-[length:min(1em,6.5vw)] whitespace-nowrap";

// A window over the page, which scrolls by itself on a short screen. Its margins are in pixels, or
// large text would leave a narrow phone's window too narrow for its words.
export const dialogClass =
  "m-auto max-h-[calc(100dvh-2rem)] w-[min(24rem,calc(100%-32px))] max-w-none overflow-y-auto rounded-3xl bg-card p-[24px] text-card-foreground shadow-xl backdrop:bg-black/50";
