import { useState } from "react";
import { applyTheme, savedTheme, saveTheme, themes, type Theme } from "@/lib/theme";

export function ThemeChooser() {
  const [chosen, setChosen] = useState(savedTheme);

  function choose(theme: Theme) {
    setChosen(theme);
    saveTheme(theme);
    applyTheme(theme);
  }

  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 text-lg font-medium">Theme</legend>
      {/* With large text the two go under each other, and the words need the room of the dots. */}
      <div className="@container flex flex-wrap gap-1 rounded-2xl bg-secondary p-1">
        {themes.map(({ id, label }) => (
          <label
            key={id}
            className="relative flex min-h-11 flex-auto items-center justify-center gap-2 rounded-xl px-2 font-medium text-secondary-foreground has-checked:bg-card has-checked:shadow-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/80"
          >
            <input
              type="radio"
              name="theme"
              checked={chosen === id}
              onChange={() => choose(id)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            {/* The theme's own colours, whichever theme is on. */}
            <span
              data-theme={id}
              aria-hidden="true"
              className="flex shrink-0 gap-0.5 @max-[12rem]:hidden"
            >
              <span className="size-3 rounded-full border border-input bg-background" />
              <span className="size-3 rounded-full bg-(--nail-2)" />
              <span className="size-3 rounded-full bg-(--nail-3)" />
            </span>
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
