import { useState } from "react";
import { ActionsMenu, type Action } from "@/ActionsMenu";
import { removeSplit, saveSplit, type Split, type Worker, type WorkerKind } from "@/api";
import { kindNames } from "@/lib/kind";
import { percentageAction } from "@/lib/percent";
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
          if (!confirmLeaving()) return false;
          setOpen(isOpen(form) ? null : { id, form });
        };
        const percentages = splits.filter(({ workerId }) => workerId === id);
        const actions: Action[] = [];
        if (kind === "employee") {
          actions.push({
            label: `${percentageAction(isOpen("percentage"), percentages)} percentage`,
            onSelect: () => toggle("percentage"),
          });
        }
        // The open name form has its own Cancel.
        if (!isOpen("name")) {
          actions.push({ label: "Change name", movesFocus: true, onSelect: () => toggle("name") });
        }
        actions.push({
          label: "Remove",
          destructive: true,
          movesFocus: true,
          onSelect: () => {
            if (!confirmLeaving()) return false;
            setOpen(null);
            onRemove(worker);
          },
        });
        return (
          <li key={id} className="py-3">
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 grow flex-wrap items-center gap-3.5">
                <svg viewBox="0 0 32 72" aria-hidden="true" className="h-9 shrink-0">
                  <Nail color={kinds[kind].color} />
                </svg>
                <span className="grow basis-16 text-lg font-medium wrap-anywhere">{name}</span>{" "}
                <span className="ml-auto text-sm wrap-anywhere text-muted-foreground">
                  {kinds[kind].label}
                </span>
              </div>
              <ActionsMenu label={`Actions for ${name}`} disabled={sending} actions={actions} />
            </div>{" "}
            {kind === "employee" && (
              <PercentageSetting
                of={{ employee: name }}
                list={percentages}
                onSave={(percentage) => saveSplit({ workerId: id, ...percentage })}
                onRemove={(percentage) => removeSplit({ workerId: id, ...percentage })}
                open={isOpen("percentage")}
                sending={sending}
                onSendingChange={setSending}
                onUnsavedChange={onUnsavedChange}
                onSent={onSplitSent}
                onLoginEnded={onLoginEnded}
              />
            )}
            {isOpen("name") && (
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
            )}
          </li>
        );
      })}
    </ul>
  );
}
