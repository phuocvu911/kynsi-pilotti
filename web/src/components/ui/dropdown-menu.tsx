import { Menu } from "@base-ui/react/menu";
import { cn } from "cn";
import { Check } from "lucide-react";

const DropdownMenu = Menu.Root;

function DropdownMenuTrigger(props: Menu.Trigger.Props) {
  return <Menu.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

// Below the trigger's right edge, and kept inside the screen: text wraps and a long menu scrolls.
function DropdownMenuContent({ className, ...props }: Menu.Popup.Props) {
  return (
    <Menu.Portal>
      <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
        <Menu.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            "max-h-(--available-height) max-w-(--available-width) min-w-[min(11rem,var(--available-width))] origin-(--transform-origin) overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg outline-none motion-safe:animate-pop-in",
            className,
          )}
          {...props}
        />
      </Menu.Positioner>
    </Menu.Portal>
  );
}

function DropdownMenuItem({
  className,
  variant = "default",
  ...props
}: Menu.Item.Props & { variant?: "default" | "destructive" }) {
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      className={cn(
        "flex min-h-11 cursor-default items-center rounded-lg px-3 py-2 text-base wrap-anywhere outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/80 focus-visible:ring-inset data-highlighted:bg-muted",
        variant === "destructive" && "text-destructive data-highlighted:bg-destructive/10",
        className,
      )}
      {...props}
    />
  );
}

const DropdownMenuRadioGroup = Menu.RadioGroup;

// One of several choices, with a check mark on the chosen one. Choosing closes the menu.
function DropdownMenuRadioItem({ className, children, ...props }: Menu.RadioItem.Props) {
  return (
    <Menu.RadioItem
      data-slot="dropdown-menu-radio-item"
      closeOnClick
      className={cn(
        "flex min-h-11 cursor-default items-center justify-between gap-3 rounded-lg px-3 py-2 text-base wrap-anywhere outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/80 focus-visible:ring-inset data-highlighted:bg-muted",
        className,
      )}
      {...props}
    >
      <span className="min-w-0">{children}</span>
      <Menu.RadioItemIndicator>
        <Check aria-hidden="true" className="size-5 shrink-0" />
      </Menu.RadioItemIndicator>
    </Menu.RadioItem>
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
};
