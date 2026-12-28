import type { Split, Worker, WorkerKind } from "@/api";
import { EmployeeSplit } from "@/EmployeeSplit";
import { Nail } from "@/Nail";

const kinds: Record<WorkerKind, { label: string; color: string }> = {
  employee: { label: "Employee", color: "var(--nail-3)" },
  chair_renter: { label: "Chair renter", color: "var(--nail-5)" },
};

export function WorkerList({
  workers,
  splits,
  onSplitChanged,
  onLoginEnded,
}: {
  workers: Worker[];
  splits: Split[];
  onSplitChanged: () => void;
  onLoginEnded: () => void;
}) {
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
          <div className="flex items-center gap-3.5">
            <svg viewBox="0 0 32 72" aria-hidden="true" className="h-9 shrink-0">
              <Nail color={kinds[kind].color} />
            </svg>
            <span className="min-w-0 flex-1 text-lg font-medium wrap-anywhere">{name}</span>{" "}
            <span className="shrink-0 text-sm text-muted-foreground">{kinds[kind].label}</span>
          </div>{" "}
          {kind === "employee" && (
            <EmployeeSplit
              workerId={id}
              name={name}
              splits={splits.filter(({ workerId }) => workerId === id)}
              onChanged={onSplitChanged}
              onLoginEnded={onLoginEnded}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
