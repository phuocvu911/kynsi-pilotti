import { useEffect, useRef, useState } from "react";
import { fetchWorkers, type Worker } from "@/api";
import { AddWorkerForm } from "@/AddWorkerForm";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";
import { WorkerList } from "@/WorkerList";

export function Workers({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [workers, setWorkers] = useState<Worker[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Moves screen readers to the new screen after logging in.
  useEffect(() => {
    if (focusOnOpen) headingRef.current?.focus();
  }, [focusOnOpen]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWorkers(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result === "loggedOut") onLoginEnded();
      else setWorkers(result);
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const load = () => setAttempt((previous) => previous + 1);

  return (
    <>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mb-5 font-heading text-4xl font-semibold outline-none"
      >
        Workers
      </h1>
      <div className="flex flex-col gap-5">
        <section aria-label="All workers" className={cardClass}>
          {workers === "loading" && (
            <p role="status" className="text-muted-foreground">
              Loading…
            </p>
          )}
          {workers === "failed" && (
            <>
              <p role="alert">
                The workers can’t be shown right now. Check your connection, or try again in a
                moment.
              </p>
              <Button
                className="h-12 w-full rounded-xl text-base"
                onClick={() => {
                  setWorkers("loading");
                  load();
                }}
              >
                Try again
              </Button>
            </>
          )}
          {Array.isArray(workers) && <WorkerList workers={workers} />}
        </section>
        <AddWorkerForm onAdded={load} onLoginEnded={onLoginEnded} />
      </div>
    </>
  );
}
