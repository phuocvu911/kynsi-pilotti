import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorMessage({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="alert"
      className="@container flex gap-[10px] rounded-xl bg-destructive/8 px-[14px] py-3 font-medium text-destructive"
    >
      {/* With large text on a narrow phone, a long word needs the icon's room. */}
      <CircleAlert aria-hidden="true" className="mt-0.5 size-[20px] shrink-0 @max-[9rem]:hidden" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
