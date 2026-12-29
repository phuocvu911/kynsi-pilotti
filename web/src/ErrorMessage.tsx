import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorMessage({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="alert"
      className="flex gap-[10px] rounded-xl bg-destructive/8 px-[14px] py-3 font-medium text-destructive"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-[20px] shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
