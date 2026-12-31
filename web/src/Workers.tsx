import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSplits, fetchWorkers, type Split, type Worker } from "@/api";
import { AddWorkerForm } from "@/AddWorkerForm";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/day";
import { cardClass, columnsClass } from "@/lib/styles";
import { OutdatedWarning } from "@/OutdatedWarning";
import { RemoveDialog } from "@/RemoveDialog";
import { SavedPopup, type Saved } from "@/SavedPopup";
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
  const [removingId, setRemovingId] = useState<number | null>(null);
  // What was last done to a worker: a removal, or what the pop-up says about a new name.
  const [done, setDone] = useState<string | Saved | null>(null);
  const removal = typeof done === "string" ? done : null;
  const doneRef = useRef<HTMLParagraphElement>(null);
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

  // Shows a change at once, so that a removed worker is gone even if the list can't be loaded.
  function change(id: number, changes: Partial<Worker>) {
    setLoaded((previous) => {
      if (typeof previous !== "object") return previous;
      const workers = previous.workers.map((worker) =>
        worker.id === id ? { ...worker, ...changes } : worker,
      );
      return { ...previous, workers };
    });
  }

  // The button that had the focus is gone. A new name keeps its row, so its dots have the focus.
  useEffect(() => {
    if (removal) doneRef.current?.focus();
  }, [removal]);

  const workers = typeof loaded === "object" ? loaded.workers : [];
  const removing = workers.find(({ id }) => id === removingId);
  // Also when the answer got lost, and the list shows that they are removed.
  if (removing?.lastDay) {
    setRemovingId(null);
    setDone(`${removing.name} is removed. Their last day was ${formatDate(removing.lastDay)}.`);
  }

  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen}>Workers</ScreenHeading>
      <div className={columnsClass}>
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
          {typeof loaded === "object" && (
            <WorkerList
              workers={loaded.workers.filter(({ lastDay }) => !lastDay)}
              splits={loaded.splits}
              warning={outdated && <OutdatedWarning onRetry={load} />}
              onRenamed={(id, before, name) => {
                change(id, { name });
                setDone({ title: "Saved, looking good!", text: `${before} is now ${name}.` });
                load();
              }}
              onRemove={({ id }) => {
                setDone(null);
                setRemovingId(id);
              }}
              onSent={load}
              // Closing a percentage keeps the typed name, so it asks only about the percentage.
              confirmLeaving={() => !unsaved.current.percentage || confirmLeaving()}
              onUnsavedChange={onPercentageUnsavedChange}
              onSplitSent={load}
              onLoginEnded={onLoginEnded}
            />
          )}
          {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
          <p
            ref={doneRef}
            role="status"
            tabIndex={-1}
            className="text-center font-medium wrap-anywhere outline-none empty:-mt-5"
          >
            {removal}
          </p>
        </section>
        {removing && !removing.lastDay && (
          <RemoveDialog
            worker={removing}
            onRemoved={(lastDay) => change(removing.id, { lastDay })}
            onCancel={() => setRemovingId(null)}
            onSent={load}
            onLoginEnded={onLoginEnded}
          />
        )}
        <AddWorkerForm
          onAdded={load}
          onUnsavedChange={onNameUnsavedChange}
          onLoginEnded={onLoginEnded}
        />
      </div>
      <SavedPopup message={typeof done === "object" ? done : null} />
    </>
  );
}
