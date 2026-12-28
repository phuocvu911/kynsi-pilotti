import { Button } from "@/components/ui/button";

// For data that stays on screen when it could not be loaded again after a change.
export function OutdatedWarning({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p role="alert" className="font-medium">
        This list may be out of date.
      </p>
      <Button
        variant="outline"
        className="h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base"
        onClick={onRetry}
      >
        Try again
      </Button>
    </div>
  );
}
