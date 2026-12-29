import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSplits, fetchWorkers, type Split, type Worker } from "@/api";
import { AddWorkerForm } from "@/AddWorkerForm";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/lib/styles";
import { OutdatedWarning } from "@/OutdatedWarning";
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
  // Two forms can hold something unsaved here: the new worker's and one percentage.
  const unsaved = useRef({ name: false, percentage: false });
  const report = useCallback(
    (form: "name" | "percentage", isUnsaved: boolean) => {
      unsaved.current[form] = isUnsaved;
      onUnsavedChange(unsaved.current.name || unsaved.current.percentage);
    },
    [onUnsavedChange],
  );
  const onNameUnsavedChange = useCallback((is: boolean) => report("name", is), [report]);
  const onPercentageUnsavedChange = useCallback(
    (is: boolean) => report("percentage", is),
    [report],
  );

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
          {typeof loaded === "object" && outdated && <OutdatedWarning onRetry={load} />}
          {typeof loaded === "object" && (
            <WorkerList
              {...loaded}
              // Closing a percentage keeps the typed name, so it asks only about the percentage.
              confirmLeaving={() => !unsaved.current.percentage || confirmLeaving()}
              onUnsavedChange={onPercentageUnsavedChange}
              onSplitSent={load}
              onLoginEnded={onLoginEnded}
            />
          )}
        </section>
        <AddWorkerForm
          onAdded={load}
          onUnsavedChange={onNameUnsavedChange}
          onLoginEnded={onLoginEnded}
        />
      </div>
    </>
  );
}
