import { Eye, EyeOff } from "lucide-react";
import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { inputClass } from "@/lib/styles";

// A password field with a button that shows what was typed. The form holds whether it is shown,
// so that it can hide the password again.
export function PasswordInput({
  shown,
  onShownChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "className"> & {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}) {
  return (
    <div className="relative">
      <Input
        {...props}
        type={shown ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        required
        className={`${inputClass} pr-13`}
      />
      <button
        type="button"
        aria-label="Show password"
        aria-pressed={shown}
        onClick={() => onShownChange(!shown)}
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/80"
      >
        {shown ? (
          <EyeOff aria-hidden="true" className="size-5" />
        ) : (
          <Eye aria-hidden="true" className="size-5" />
        )}
      </button>
    </div>
  );
}
