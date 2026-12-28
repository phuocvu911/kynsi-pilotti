import { useEffect, useState } from "react";
import { fetchSession, type Session } from "@/api";
import { Button } from "@/components/ui/button";
import { LoggedIn } from "@/LoggedIn";
import { LoginForm } from "@/LoginForm";
import { NailRow } from "@/NailRow";
import { cardClass } from "@/lib/styles";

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
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:justify-center">
      <header className="mb-8 flex flex-col items-center gap-5 text-center">
        <NailRow />
        <h1 className="font-heading text-4xl font-semibold">Kynsi Pilotti</h1>
      </header>

      {session.status === "loading" && (
        <p role="status" className="text-center text-muted-foreground">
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
        <div className={cardClass}>
          <p role="alert">
            Kynsi Pilotti can’t be opened right now. Check your connection, or try again in a
            moment.
          </p>
          <Button className="h-12 w-full rounded-xl text-base" onClick={checkSession}>
            Try again
          </Button>
        </div>
      )}
    </main>
  );
}

export default App;
