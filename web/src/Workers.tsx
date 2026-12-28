import { useEffect, useState } from "react";
import { fetchSplits, fetchWorkers, type Split, type Worker } from "@/api";
import { AddWorkerForm } from "@/AddWorkerForm";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";
import { ScreenHeading } from "@/ScreenHeading";
import { WorkerList } from "@/WorkerList";

export function Workers({
  focusOnOpen,
  confirmLeaving,
  onUnsavedChange,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean) => void;
  onLoginEnded: () => void;
}) {
  const [loaded, setLoaded] = useState<
    { workers: Worker[]; splits: Split[] } | "loading" | "failed"
  >("loading");
  // The list on screen could not be loaded again after a change.
  const [outdated, setOutdated] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([fetchWorkers(controller.signal), fetchSplits(controller.signal)]).then(
      ([workers, splits]) => {
        if (controller.signal.aborted) return;
        if (workers === "loggedOut" || splits === "loggedOut") onLoginEnded();
        else if (workers === "failed" || splits === "failed") {
          // Keeps a list that is already shown, because its form may hold something unsaved.
          setLoaded((previous) => (previous === "loading" ? "failed" : previous));
          setOutdated(true);
        } else {
          setLoaded({ workers, splits });
          setOutdated(false);
        }
      },
    );
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const load = () => setAttempt((previous) => previous + 1);

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Workers</ScreenHeading>
      <div className="flex flex-col gap-5">
        <section aria-label="All workers" className={cardClass}>
          {loaded === "loading" && (
            <p role="status" className="text-muted-foreground">
              Loading…
            </p>
          )}
          {loaded === "failed" && (
            <>
              <p role="alert">
                The workers can’t be shown right now. Check your connection, or try again in a
                moment.
              </p>
              <Button
                className="h-12 w-full rounded-xl text-base"
                onClick={() => {
                  setLoaded("loading");
                  load();
                }}
              >
                Try again
              </Button>
            </>
          )}
          {typeof loaded === "object" && outdated && (
            <div className="flex items-center justify-between gap-3">
              <p role="alert" className="font-medium">
                This list may be out of date.
              </p>
              <Button
                variant="outline"
                className="h-11 shrink-0 rounded-xl border-input bg-card px-4 text-base"
                onClick={load}
              >
                Try again
              </Button>
            </div>
          )}
          {typeof loaded === "object" && (
            <WorkerList
              {...loaded}
              confirmLeaving={confirmLeaving}
              onUnsavedChange={onUnsavedChange}
              onSplitSent={load}
              onLoginEnded={onLoginEnded}
            />
          )}
        </section>
        <AddWorkerForm onAdded={load} onLoginEnded={onLoginEnded} />
      </div>
    </>
  );
}
