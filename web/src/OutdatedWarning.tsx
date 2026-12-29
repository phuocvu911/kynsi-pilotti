import { Button } from "@/components/ui/button";

// For data that stays on screen when it could not be loaded again after a change.
export function OutdatedWarning({
  what = "This list",
  onRetry,
}: {
  what?: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="alert" className="grow basis-24 font-medium">
        {what} may be out of date.
      </p>
      <Button
        variant="outline"
        className="ml-auto h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base"
        onClick={onRetry}
      >
        Try again
      </Button>
    </div>
  );
}
