import { useEffect, useState } from "react";
import { fetchSession, type Session } from "@/api";
import { Button } from "@/components/ui/button";
import { LoggedIn } from "@/LoggedIn";
import { LoginForm } from "@/LoginForm";
import { NailRow } from "@/NailRow";
import { RegisterForm } from "@/RegisterForm";
import { cardClass } from "@/lib/styles";
import { cn } from "@/lib/utils";

// Why the login form is showing.
const loginNotices = {
  logIn: "The login did not stay active. Try again.",
  logOut: "You are logged out.",
  loginEnded: "Your login has ended. Log in again.",
  ownerExists: "This salon already has a login. Log in.",
};

function App() {
  const [session, setSession] = useState<Session | { status: "loading" }>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [loginReason, setLoginReason] = useState<keyof typeof loginNotices | null>(null);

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

  // After logging in or registering, which both set the login cookies.
  function openApp() {
    setLoginReason("logIn");
    checkSession();
  }

  function showLogin(reason: "logOut" | "loginEnded" | "ownerExists") {
    setLoginReason(reason);
    setSession({ status: "loggedOut" });
  }

  return (
    <main
      className={cn(
        "mx-auto flex min-h-svh w-full max-w-md flex-col px-[20px] pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:justify-center",
        // Only the app itself uses the width of a desktop screen.
        session.status === "loggedIn" && "lg:max-w-7xl lg:justify-start lg:px-10",
      )}
    >
      {session.status !== "loggedIn" && (
        <header className="mb-8 flex flex-col items-center gap-5 text-center">
          <NailRow />
          <h1 className="font-heading text-4xl font-semibold">Kynsi Pilotti</h1>
        </header>
      )}

      {session.status === "loading" && (
        <p role="status" className="text-center text-muted-foreground">
          Opening…
        </p>
      )}
      {session.status === "loggedOut" && (
        <LoginForm notice={loginReason && loginNotices[loginReason]} onLoggedIn={openApp} />
      )}
      {session.status === "noOwner" && (
        <RegisterForm onRegistered={openApp} onOwnerExists={() => showLogin("ownerExists")} />
      )}
      {session.status === "loggedIn" && (
        <LoggedIn
          email={session.email}
          focusOnOpen={loginReason === "logIn"}
          onLoggedOut={() => showLogin("logOut")}
          onLoginEnded={() => showLogin("loginEnded")}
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
