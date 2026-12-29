import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchWorkers, type Worker } from "@/api";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/day";
import { kindNames } from "@/lib/kind";
import { cardClass } from "@/lib/styles";
import { RecordView } from "@/RecordView";
import { ScreenHeading } from "@/ScreenHeading";

type Removed = Worker & { lastDay: string };

// The removed workers, by the year of their last day, with everything kept about each.
export function Archive({
  focusOnOpen,
  onLoginEnded,
}: {
  focusOnOpen: boolean;
  onLoginEnded: () => void;
}) {
  const [workers, setWorkers] = useState<Removed[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [year, setYear] = useState<string | null>(null);
  const [opened, setOpened] = useState<Removed | null>(null);
  // Whether a record has been closed, so that the focus goes back to the heading.
  const [returned, setReturned] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWorkers(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result === "loggedOut") onLoginEnded();
      else if (result === "failed") setWorkers("failed");
      else {
        setWorkers(
          result
            .filter((worker): worker is Removed => worker.lastDay !== undefined)
            .toSorted((a, b) => b.lastDay.localeCompare(a.lastDay)),
        );
      }
    });
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (opened) {
    return (
      <RecordView
        worker={opened}
        onBack={() => {
          setOpened(null);
          setReturned(true);
        }}
        onLoginEnded={onLoginEnded}
      />
    );
  }

  const years =
    typeof workers === "object"
      ? [...new Set(workers.map(({ lastDay }) => lastDay.slice(0, 4)))]
      : [];
  const shown = year ?? years[0] ?? "";
  return (
    <>
      <ScreenHeading focusOnOpen={focusOnOpen || returned}>Archive</ScreenHeading>
      <section aria-label="Archive" className={cardClass}>
        {workers === "loading" && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        {workers === "failed" && (
          <>
            <p role="alert">
              The archive can’t be shown right now. Check your connection, or try again in a moment.
            </p>
            <Button
              className="h-12 w-full rounded-xl text-base"
              onClick={() => {
                setWorkers("loading");
                setAttempt((previous) => previous + 1);
              }}
            >
              Try again
            </Button>
          </>
        )}
        {typeof workers === "object" && workers.length === 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-lg font-medium">Nobody is in the archive</p>
            <p className="text-muted-foreground">
              A worker you remove on the workers screen is kept here.
            </p>
          </div>
        )}
        {typeof workers === "object" && workers.length > 0 && (
          <>
            <div
              role="group"
              aria-label="Year of the last day"
              className="flex flex-wrap gap-1 rounded-2xl bg-secondary p-1"
            >
              {years.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === shown}
                  className="min-h-11 flex-1 rounded-xl px-2 font-medium text-secondary-foreground tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/80 aria-pressed:bg-card aria-pressed:shadow-sm"
                  onClick={() => setYear(option)}
                >
                  {option}
                </button>
              ))}
            </div>
            <ul role="list" aria-label="Removed workers" className="-my-3 divide-y">
              {workers
                .filter(({ lastDay }) => lastDay.startsWith(shown))
                .map((worker) => (
                  <li key={worker.id}>
                    <button
                      type="button"
                      className="flex min-h-16 w-full items-center gap-3 rounded-xl py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/80"
                      onClick={() => setOpened(worker)}
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        <span className="block text-lg font-medium">{worker.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {kindNames[worker.kind]}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          Last day {formatDate(worker.lastDay)}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted-foreground"
                      />
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
