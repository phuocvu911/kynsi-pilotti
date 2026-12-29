import { useState } from "react";
import { removeSplit, saveSplit, type Split, type Worker, type WorkerKind } from "@/api";
import { Button } from "@/components/ui/button";
import { kindNames } from "@/lib/kind";
import { PercentageSetting } from "@/PercentageSetting";
import { RenameForm } from "@/RenameForm";
import { Nail } from "@/Nail";

const kinds: Record<WorkerKind, { label: string; color: string }> = {
  employee: { label: kindNames.employee, color: "var(--nail-3)" },
  chair_renter: { label: kindNames.chair_renter, color: "var(--nail-5)" },
};

export function WorkerList({
  workers,
  splits,
  confirmLeaving,
  onUnsavedChange,
  onSplitSent,
  onRenamed,
  onRemove,
  onSent,
  onLoginEnded,
}: {
  workers: Worker[];
  splits: Split[];
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean) => void;
  onSplitSent: () => void;
  onRenamed: (id: number, before: string, name: string) => void;
  onRemove: (worker: Worker) => void;
  // The server may have changed a worker.
  onSent: () => void;
  onLoginEnded: () => void;
}) {
  // One form at a time, so that only one can hold something unsaved.
  const [open, setOpen] = useState<{ id: number; form: "percentage" | "name" } | null>(null);
  const [sending, setSending] = useState(false);
  if (workers.length === 0) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-lg font-medium">No workers yet</p>
        <p className="text-muted-foreground">Add everyone who does nails at the salon.</p>
      </div>
    );
  }
  return (
    // Safari drops the list role from lists without bullets unless it is stated.
    <ul role="list" className="-my-3 divide-y">
      {workers.map((worker) => {
        const { id, name, kind } = worker;
        const isOpen = (form: "percentage" | "name") => open?.id === id && open.form === form;
        const toggle = (form: "percentage" | "name") => {
          if (confirmLeaving()) setOpen(isOpen(form) ? null : { id, form });
        };
        return (
          <li key={id} className="py-3">
            <div className="flex flex-wrap items-center gap-3.5">
              <svg viewBox="0 0 32 72" aria-hidden="true" className="h-9 shrink-0">
                <Nail color={kinds[kind].color} />
              </svg>
              <span className="grow basis-16 text-lg font-medium wrap-anywhere">{name}</span>{" "}
              <span className="ml-auto shrink-0 text-sm text-muted-foreground">
                {kinds[kind].label}
              </span>
            </div>{" "}
            {kind === "employee" && (
              <PercentageSetting
                of={{ employee: name }}
                list={splits.filter(({ workerId }) => workerId === id)}
                onSave={(percentage) => saveSplit({ workerId: id, ...percentage })}
                onRemove={(percentage) => removeSplit({ workerId: id, ...percentage })}
                open={isOpen("percentage")}
                sending={sending}
                onToggle={() => toggle("percentage")}
                onSendingChange={setSending}
                onUnsavedChange={onUnsavedChange}
                onSent={onSplitSent}
                onLoginEnded={onLoginEnded}
              />
            )}
            {isOpen("name") ? (
              <div className="pt-3">
                <RenameForm
                  worker={worker}
                  onRenamed={(before, next) => {
                    setOpen(null);
                    onRenamed(id, before, next);
                  }}
                  onCancel={() => setOpen(null)}
                  onSent={onSent}
                  onUnsavedChange={onUnsavedChange}
                  onLoginEnded={onLoginEnded}
                />
              </div>
            ) : (
              <div className="flex flex-wrap justify-end gap-2 pt-3">
                <Button
                  variant="outline"
                  className="h-11 rounded-xl border-input bg-card px-4 text-base"
                  onClick={() => toggle("name")}
                >
                  Change name<span className="sr-only"> of {name}</span>
                </Button>
                <Button
                  variant="ghost"
                  className="h-11 rounded-xl px-4 text-base text-destructive"
                  onClick={() => {
                    if (!confirmLeaving()) return;
                    setOpen(null);
                    onRemove(worker);
                  }}
                >
                  Remove<span className="sr-only"> {name}</span>
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
