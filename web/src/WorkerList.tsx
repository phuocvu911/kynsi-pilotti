import { useState } from "react";
import { removeSplit, saveSplit, type Split, type Worker, type WorkerKind } from "@/api";
import { PercentageSetting } from "@/PercentageSetting";
import { Nail } from "@/Nail";

const kinds: Record<WorkerKind, { label: string; color: string }> = {
  employee: { label: "Employee", color: "var(--nail-3)" },
  chair_renter: { label: "Chair renter", color: "var(--nail-5)" },
};

export function WorkerList({
  workers,
  splits,
  confirmLeaving,
  onUnsavedChange,
  onSplitSent,
  onLoginEnded,
}: {
  workers: Worker[];
  splits: Split[];
  confirmLeaving: () => boolean;
  onUnsavedChange: (unsaved: boolean) => void;
  onSplitSent: () => void;
  onLoginEnded: () => void;
}) {
  // One form at a time, so that only one can hold something unsaved.
  const [openId, setOpenId] = useState<number | null>(null);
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
      {workers.map(({ id, name, kind }) => (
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
              open={openId === id}
              sending={sending}
              onToggle={() => {
                if (confirmLeaving()) setOpenId(openId === id ? null : id);
              }}
              onSendingChange={setSending}
              onUnsavedChange={onUnsavedChange}
              onSent={onSplitSent}
              onLoginEnded={onLoginEnded}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
