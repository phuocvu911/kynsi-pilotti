import { ActionsMenu } from "@/ActionsMenu";

// Who is logged in, and the way to log out.
export function Profile({
  email,
  loggingOut,
  onLogOut,
}: {
  email: string;
  loggingOut: boolean;
  onLogOut: () => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 text-lg font-medium wrap-anywhere">Profile</h2>
        <ActionsMenu
          label="Actions for your profile"
          disabled={loggingOut}
          actions={[{ label: "Log out", onSelect: onLogOut }]}
        />
      </div>
      <p className="text-sm text-muted-foreground wrap-anywhere">Logged in as {email}</p>
      {/* Stays on the page while empty, or screen readers miss it. The margin undoes the gap. */}
      <p role="status" className="text-sm font-medium empty:-mt-1">
        {loggingOut && "Logging out…"}
      </p>
    </div>
  );
}
