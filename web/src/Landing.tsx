import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";
import { HandArt } from "@/HandArt";
import { cn } from "@/lib/utils";
import { ThemeChooser } from "@/ThemeChooser";

const features = [
  { name: "Daily sales", line: "One total per employee, typed in under a minute." },
  { name: "Monthly split", line: "Each employee’s share, from sales without VAT." },
  { name: "Rent invoices", line: "A PDF in Finnish for each chair renter." },
  { name: "VAT", line: "An estimate for each month." },
  { name: "Profit", line: "What a month leaves after pay and costs." },
  { name: "Inventory", line: "What you have, and what is running low." },
];

const textLink =
  "inline-flex min-h-11 items-center rounded-full font-medium underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/80";

// A link that looks like a button. With large text its words can wrap.
const pill =
  "h-auto min-h-11 max-w-full min-w-0 shrink rounded-full py-2 text-center text-base whitespace-normal";

// The app's front page, before logging in.
export function Landing({ action }: { action: "Log in" | "Create your login" }) {
  // The page appears after the browser has looked for the part that the address names.
  useEffect(() => {
    if (location.hash === "#features") document.getElementById("features")?.scrollIntoView();
  }, []);

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-[1100px] flex-col pt-[max(1rem,env(safe-area-inset-top))] pr-[max(20px,env(safe-area-inset-right))] pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] wrap-anywhere">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="font-heading text-xl font-semibold">Kynsi Pilotti</p>
        <div className="flex min-w-0 items-center gap-6">
          <a href="#features" className={cn(textLink, "max-sm:hidden")}>
            What it does
          </a>
          <a href="#login" className={cn(buttonVariants(), pill, "px-5")}>
            {action}
          </a>
        </div>
      </header>

      <main>
        <div className="grid items-center gap-10 py-10 lg:grid-cols-2 lg:gap-16 lg:py-20">
          <div className="flex flex-col items-start gap-6">
            <p className="text-sm font-semibold tracking-widest text-primary uppercase">
              For one nail salon in Finland
            </p>
            <h1 className="font-heading text-[length:min(2.75rem,12vw)] leading-[1.08] font-medium tracking-tight text-balance sm:text-[length:min(3.75rem,9vw)] lg:text-[length:min(4.5rem,6.2vw)]">
              Salon sums, done with care.
            </h1>
            <p className="max-w-md text-lg text-pretty text-muted-foreground">
              Type in the day’s sales. Kynsi Pilotti works out each employee’s share, the rent
              invoices and the VAT estimate.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <a href="#login" className={cn(buttonVariants(), pill, "min-h-13 px-8")}>
                {action}
              </a>
              <a href="#features" className={textLink}>
                See what it does
              </a>
            </div>
          </div>
          <HandArt className="mx-auto h-auto w-full max-w-lg" />
        </div>

        <section
          id="features"
          aria-labelledby="features-heading"
          className="scroll-mt-6 py-10 lg:py-16"
        >
          <h2 id="features-heading" className="mb-6 font-heading text-3xl font-medium">
            What it does
          </h2>
          <ul role="list" className="grid md:grid-cols-2 md:gap-x-16">
            {features.map(({ name, line }) => (
              <li key={name} className="border-t py-5">
                <h3 className="font-heading text-xl font-medium">{name}</h3>
                <p className="mt-1 text-muted-foreground">{line}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="mt-auto flex flex-col gap-6 border-t pt-8 sm:flex-row sm:items-end sm:justify-between">
        {/* Level with the theme's choices beside it. */}
        <p className="text-muted-foreground sm:pb-3.5">Bookings stay in Timma.</p>
        <div className="sm:w-72">
          <ThemeChooser />
        </div>
      </footer>
    </div>
  );
}
