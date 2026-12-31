import { EllipsisVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface Action {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

// The actions on something, behind three dots. The label says on what. After a choice, the focus
// goes back to the dots, unless something else has taken it, such as a field, a dialog or a message.
export function ActionsMenu({
  id,
  label,
  disabled = false,
  actions,
}: {
  // To find the three dots again.
  id?: string;
  label: string;
  disabled?: boolean;
  actions: Action[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        id={id}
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
      <DropdownMenuContent>
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.label}
            variant={action.destructive ? "destructive" : "default"}
            onClick={action.onSelect}
          >
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
