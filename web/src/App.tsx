import { useEffect, useState } from "react";
import { fetchSession, type Session } from "@/api";
import { Button } from "@/components/ui/button";
import { LoggedIn } from "@/LoggedIn";
import { LoginForm } from "@/LoginForm";

// Why the login form is showing after the owner pressed something.
const loginNotices = {
  logIn: "The login did not stay active. Try again.",
  logOut: "You are logged out.",
};

function App() {
  const [session, setSession] = useState<Session | { status: "loading" }>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [lastAction, setLastAction] = useState<"logIn" | "logOut" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchSession(controller.signal).then((result) => {
      if (!controller.signal.aborted) setSession(result);
    });
    return () => controller.abort();
  }, [attempt]);

  function checkSession() {
    setSession({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-sm flex-col px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="mb-8">
        {/* A polished almond nail, the one decoration. */}
        <div
          aria-hidden="true"
          className="relative mb-4 h-14 w-10 rounded-[50%_50%_45%_45%/62%_62%_30%_30%] bg-primary after:absolute after:top-3 after:left-2 after:h-6 after:w-1.5 after:rounded-full after:bg-primary-foreground/45"
        />
        <h1 className="font-heading text-3xl font-bold tracking-tight">Kynsi Pilotti</h1>
      </header>

      {session.status === "loading" && (
        <p role="status" className="text-muted-foreground">
          Opening…
        </p>
      )}
      {session.status === "loggedOut" && (
        <LoginForm
          notice={lastAction && loginNotices[lastAction]}
          onLoggedIn={() => {
            setLastAction("logIn");
            checkSession();
          }}
        />
      )}
      {session.status === "loggedIn" && (
        <LoggedIn
          email={session.email}
          focusOnOpen={lastAction === "logIn"}
          onLoggedOut={() => {
            setLastAction("logOut");
            setSession({ status: "loggedOut" });
          }}
        />
      )}
      {session.status === "failed" && (
        <div className="flex flex-col gap-5">
          <p role="alert">
            Kynsi Pilotti can’t be opened right now. Check your connection, or try again in a
            moment.
          </p>
          <Button className="h-12 w-full text-base" onClick={checkSession}>
            Try again
          </Button>
        </div>
      )}
    </main>
  );
}

export default App;
