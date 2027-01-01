import {
  Archive,
  Boxes,
  ChevronRight,
  PackageMinus,
  Percent,
  ReceiptText,
  Truck,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { ScreenHeading } from "@/ScreenHeading";
import { ThemeChooser } from "@/ThemeChooser";

// The screens that have no tab of their own.
const links = [
  {
    href: "#rent",
    label: "Rent",
    line: "Invoices for your chair renters",
    Icon: ReceiptText,
  },
  { href: "#vat", label: "VAT", line: "The estimate for a month", Icon: Percent },
  {
    href: "#workers",
    label: "Workers",
    line: "Employees, chair renters and percentages",
    Icon: Users,
  },
  {
    href: "#inventory",
    label: "Inventory",
    line: "What you have, and what is running low",
    Icon: Boxes,
  },
  {
    href: "#low-stock",
    label: "Low stock",
    line: "What is running low, shop by shop",
    Icon: PackageMinus,
  },
  {
    href: "#suppliers",
    label: "Suppliers",
    line: "Where you order, delivery days and shipping",
    Icon: Truck,
  },
  { href: "#archive", label: "Archive", line: "Workers who have left, by year", Icon: Archive },
];

export function More({ focusOnOpen, profile }: { focusOnOpen: boolean; profile: ReactNode }) {
  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>More</ScreenHeading>
      <ul role="list" className={cn(cardClass, "@container gap-0 divide-y py-2")}>
        {links.map(({ href, label, line, Icon }) => (
          <li key={href}>
            {/* The label alone names the link, and the line describes it. */}
            <a
              href={href}
              aria-labelledby={`${href}-label`}
              aria-describedby={`${href}-line`}
              className="flex min-h-16 items-center gap-3 rounded-xl py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/80"
            >
              {/* With large text the words need the room of the icons. */}
              <Icon
                aria-hidden="true"
                className="size-6 shrink-0 text-primary @max-[12rem]:hidden"
              />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span id={`${href}-label`} className="block text-lg font-medium">
                  {label}
                </span>
                <span id={`${href}-line`} className="block text-sm text-muted-foreground">
                  {line}
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-5 shrink-0 text-muted-foreground @max-[12rem]:hidden"
              />
            </a>
          </li>
        ))}
      </ul>
      <div className={cn(cardClass, "mt-4")}>
        <ThemeChooser />
      </div>
      <div className={cn(cardClass, "mt-4")}>{profile}</div>
    </>
  );
}
