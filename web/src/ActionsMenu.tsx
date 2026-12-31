import { EllipsisVertical } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface Action {
  label: string;
  // False when it did nothing, such as after a question that was answered with no.
  onSelect: () => boolean | void;
  destructive?: boolean;
  // It puts the focus somewhere itself. Otherwise the focus goes back to the three dots.
  movesFocus?: boolean;
}

// The actions on something, behind three dots. The label says on what.
export function ActionsMenu({
  label,
  disabled = false,
  actions,
}: {
  label: string;
  disabled?: boolean;
  actions: Action[];
}) {
  const focusMoves = useRef(false);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) focusMoves.current = false;
      }}
    >
      <DropdownMenuTrigger
        aria-label={label}
        disabled={disabled}
        render={
          <Button
            variant="ghost"
            focusableWhenDisabled
            className="size-11 rounded-xl text-muted-foreground aria-disabled:opacity-50"
          />
        }
      >
        <EllipsisVertical aria-hidden="true" className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent finalFocus={() => !focusMoves.current}>
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.label}
            variant={action.destructive ? "destructive" : "default"}
            onClick={() => {
              const did = action.onSelect() !== false;
              focusMoves.current = did && (action.movesFocus ?? false);
            }}
          >
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
