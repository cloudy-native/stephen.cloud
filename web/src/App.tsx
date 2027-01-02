import { Hub } from "aws-amplify/utils";
import { fetchAuthSession, getCurrentUser, signOut } from "aws-amplify/auth";
import { createSignal, lazy, Loading, Match, onSettled, Show, Switch } from "solid-js";
import { Authorize, isAuthorizePage } from "./auth/Authorize";
import { AuthScreens } from "./auth/AuthScreens";
import { justDeleted } from "./auth/deleted";
import { providerOf, rememberPage } from "./auth/google";
import { fileAt } from "./data/files";
import { forget } from "./data/push";
import { HELP_LINKS } from "./links";
import { Logo } from "./Logo";
import { ROUTE_KEY } from "./routeKey";

type Session = { state: "loading" } | { state: "signedOut" } | { state: "signedIn"; email: string; provider?: string };

const Workspace = lazy(() => import("./app/Workspace"), { export: "Workspace" });
const FilePage = lazy(() => import("./app/FilePage"), { export: "FilePage" });
const Security = lazy(() => import("./auth/Security"), { export: "Security" });

/** What the signed-out screens need to know. */
interface WayIn {
  signUpsClosed: boolean;
  /** People can sign in with Google. */
  google: boolean;
  /** Why coming back from Google didn't sign anyone in. */
  problem?: string;
}

export function App(props: WayIn) {
  const [session, setSession] = createSignal<Session>({ state: "loading" });

  const refresh = () =>
    getCurrentUser()
      .then(async (u) => {
        const claims = (await fetchAuthSession()).tokens?.idToken?.payload;
        // Someone from Google has a username such as google_123, and no signInDetails.
        const email = u.signInDetails?.loginId ?? (typeof claims?.email === "string" ? claims.email : u.username);
        setSession({ state: "signedIn", email, provider: providerOf(claims) });
      })
      .catch(() => setSession({ state: "signedOut" }));

  onSettled(() => {
    refresh();
    return Hub.listen("auth", ({ payload }) => {
      if (payload.event === "signedIn") refresh();
      // The next person to sign in here may be someone else. Starting the page over drops everything this account
      // had loaded: projects, undo history, open panels.
      if (payload.event === "signedOut") {
        localStorage.removeItem(ROUTE_KEY);
        // Amplify is leaving for Cognito, to end the sign-in there too. Reloading would stop it.
        if (provider()) return;
        void forget()
          .catch(() => {})
          .then(() => location.reload());
      }
    });
  });

  const email = () => {
    const s = session();
    return s.state === "signedIn" ? s.email : undefined;
  };

  const provider = () => {
    const s = session();
    return s.state === "signedIn" ? s.provider : undefined;
  };

  const leave = async () => {
    if (provider()) {
      // "Use another account" on an agent's request comes back to it.
      if (isAuthorizePage()) rememberPage();
      await forget().catch(() => {});
    }
    await signOut();
  };

  return (
    <Switch>
      <Match when={session().state === "signedOut"}>
        <SignedOut {...props} />
      </Match>
      <Match when={isAuthorizePage() && email()}>
        {(email) => <Authorize email={email()} onSignOut={() => void leave()} />}
      </Match>
      <Match when={fileAt(location.pathname) && email()}>
        <Loading fallback={<p>Loading…</p>}>
          <FilePage />
        </Loading>
      </Match>
      <Match when={email()}>
        {(email) => {
          document.getElementById("root")!.classList.add("app");
          return (
            <Loading fallback={<div class="boot">Loading…</div>}>
              <Workspace email={email()} onSignOut={() => void leave()} security={() => <Security email={email()} provider={provider()} />} />
            </Loading>
          );
        }}
      </Match>
    </Switch>
  );
}

/** Signed out: just the way in. What Stephen is lives on the public website. */
function SignedOut(props: WayIn) {
  const deleted = justDeleted();
  return (
    <main class="signedout">
      <h1>
        <Logo size={30} />
        Stephen
      </h1>
      <Show when={deleted}>
        <p class="lede" role="status">
          <b>Your account and its data are deleted.</b>
        </p>
      </Show>
      <Show when={isAuthorizePage()}>
        <p class="lede">
          <b>An app wants to connect to your Stephen.</b> Sign in to choose what it may do.
        </p>
      </Show>
      <Show when={fileAt(location.pathname)}>
        <p class="lede">
          <b>Sign in to open this file.</b>
        </p>
      </Show>
      <p class="lede">
        One person's AI-agent projects, in one place.
        <Show when={!props.signUpsClosed}>
          {" "}
          New here? Choose <b>Create account</b>: you get a workspace of your own, which no other account can see.
        </Show>
      </p>
      <AuthScreens signUpsClosed={props.signUpsClosed} google={props.google} problem={props.problem} />
      <nav class="footer" aria-label="Help">
        {HELP_LINKS.map((l) => (
          <a href={l.href} target="_blank" rel="noopener">
            {l.label}
          </a>
        ))}
      </nav>
    </main>
  );
}
