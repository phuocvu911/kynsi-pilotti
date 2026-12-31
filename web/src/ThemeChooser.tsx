import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { applyTheme, savedTheme, saveTheme, themes, type Theme } from "@/lib/theme";

export function ThemeChooser() {
  const [chosen, setChosen] = useState(savedTheme);
  const labelId = useId();
  const chosenId = useId();

  function choose(theme: Theme) {
    setChosen(theme);
    saveTheme(theme);
    applyTheme(theme);
  }

  return (
    // With large text the button goes below the word.
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <span id={labelId} className="text-lg font-medium">
        Theme
      </span>
      <DropdownMenu>
        {/* The menu's own slot name would take the place of the one that rounds buttons. */}
        <DropdownMenuTrigger
          data-slot="button"
          aria-labelledby={`${labelId} ${chosenId}`}
          render={
            <Button
              variant="outline"
              className="h-auto min-h-11 max-w-full shrink gap-[8px] rounded-xl border-input bg-card px-[12px] py-2 text-base whitespace-normal"
            />
          }
        >
          <span id={chosenId} className="min-w-0 wrap-anywhere">
            {themes.find(({ id }) => id === chosen)?.label}
          </span>
          <ChevronDown aria-hidden="true" className="size-[20px]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value={chosen} onValueChange={choose}>
            {themes.map(({ id, label }) => (
              <DropdownMenuRadioItem key={id} value={id}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
