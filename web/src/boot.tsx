import { Amplify } from "aws-amplify";
import { Hub } from "aws-amplify/utils";
import { render } from "@solidjs/web";
import { fetchAuthSession } from "aws-amplify/auth";
import { App } from "./App";
import { signedOutByDeletion } from "./auth/deleted";
import { CALLBACK, pageBefore, SIGNED_OUT, whyNot } from "./auth/google";
import { useBackend } from "./data/backend";

interface RuntimeConfig {
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  /** "api" (Aurora via /api) or "idb" (offline prototype). */
  data?: "api" | "idb";
  /** "closed": Cognito refuses new accounts, and the sign-up screen says so. */
  signUps?: "closed" | "open";
  /** Cognito's own address, and the providers people can sign in with there. Only the hosted app has them. */
  authDomain?: string;
  providers?: string[];
}

/** Deployed: /config.json from CDK. Local dev: VITE_* env vars. */
async function loadConfig(): Promise<RuntimeConfig> {
  const env = import.meta.env;
  if (env.DEV && env.VITE_USER_POOL_ID) {
    return {
      region: env.VITE_REGION ?? "us-east-1",
      userPoolId: env.VITE_USER_POOL_ID,
      userPoolClientId: env.VITE_USER_POOL_CLIENT_ID,
      // `bun run dev` proxies /api to VITE_API_PROXY when set.
      data: env.VITE_DATA ?? (env.VITE_API_PROXY ? "api" : "idb"),
      signUps: env.VITE_SIGNUPS,
    };
  }
  const res = await fetch("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`config.json: ${res.status}`);
  return res.json();
}

/**
 * On a stack with provider sign-in, before anything is shown. Amplify trades the code from Google for tokens by itself once
 * it is configured, and answers nobody until it has; or it says that it `failed`, as it also does after someone pressed
 * Back, and whoever asked it too early then waits for minutes. Then go on to the page the person left. Returns why there is
 * no sign-in, if there should be.
 */
async function comeBack(at: { pathname: string; search: string }, failed: Promise<undefined>): Promise<string | undefined> {
  const session = await Promise.race([failed, fetchAuthSession().catch(() => undefined)]);
  if (at.pathname !== CALLBACK && at.pathname !== SIGNED_OUT) return;
  history.replaceState(null, "", pageBefore());
  if (at.pathname === CALLBACK && !session?.tokens) return whyNot(at.search);
}

export async function boot(root: HTMLElement) {
  const cfg = await loadConfig();
  // Amplify tidies the address once it has the tokens.
  const at = { pathname: location.pathname, search: location.search };
  const failed = new Promise<undefined>((done) => {
    Hub.listen("auth", ({ payload }) => payload.event === "signInWithRedirect_failure" && done(undefined));
  });
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: cfg.userPoolId,
        userPoolClientId: cfg.userPoolClientId,
        loginWith: {
          email: true,
          ...(cfg.authDomain && {
            oauth: {
              domain: cfg.authDomain,
              scopes: ["openid", "email"],
              redirectSignIn: [location.origin + CALLBACK],
              redirectSignOut: [location.origin + SIGNED_OUT],
              responseType: "code",
            },
          }),
        },
      },
    },
  });
  if ((import.meta.env.VITE_DATA ?? cfg.data) === "api") {
    useBackend({
      kind: "api",
      token: async () => {
        const t = (await fetchAuthSession()).tokens?.idToken;
        if (!t) throw new Error("Not signed in");
        return t.toString();
      },
      onGone: () => void signedOutByDeletion(),
    });
  }
  const problem = cfg.authDomain ? await comeBack(at, failed) : undefined;
  const google = !!cfg.authDomain && !!cfg.providers?.includes("Google");
  render(() => <App signUpsClosed={cfg.signUps === "closed"} google={google} problem={problem} />, root);
}
