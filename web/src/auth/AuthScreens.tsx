import {
  autoSignIn,
  confirmResetPassword,
  confirmSignIn,
  confirmSignUp,
  resendSignUpCode,
  resetPassword,
  signIn,
  signInWithRedirect,
  signUp,
  type SignInOutput,
} from "aws-amplify/auth";
import { createSignal, Match, Show, Switch, untrack } from "solid-js";
import { PRIVACY_URL } from "../links";
import { refusal, rememberPage } from "./google";
import { Card, errorText, Field } from "./ui";

type Screen = "signIn" | "passkey" | "signUp" | "confirmSignUp" | "forgot" | "reset" | "totp" | "newPassword";

const PASSWORD_HINT = "12+ characters with upper, lower and a digit.";

/**
 * Signed-out flows against the Cognito API (no hosted UI). On success Amplify
 * emits `signedIn` on the auth Hub and App switches to the signed-in view.
 */
export function AuthScreens(props: { signUpsClosed: boolean; google: boolean; problem?: string }) {
  const [screen, setScreen] = createSignal<Screen>("signIn");
  const [notice, setNotice] = createSignal<string | undefined>(untrack(() => props.problem));
  const [email, setEmail] = createSignal("");
  /** Google writes addresses in small letters, and to Cognito Ann@ and ann@ are two people. */
  const address = () => (props.google ? email().trim().toLowerCase() : email());
  const [password, setPassword] = createSignal("");
  const [code, setCode] = createSignal("");

  const go = (next: Screen, msg?: string) => {
    setNotice(msg);
    setCode("");
    setScreen(next);
  };
  const link = (label: string, next: Screen) => (
    <button type="button" class="link" onClick={() => go(next)}>
      {label}
    </button>
  );

  const google = () => (
    <Show when={props.google}>
      <button
        type="button"
        class="google"
        onClick={() => {
          rememberPage();
          // Ask which account each time: Google would otherwise take the last one without a word.
          signInWithRedirect({ provider: "Google", options: { prompt: "SELECT_ACCOUNT" } }).catch((e) => setNotice(errorText(e)));
        }}
      >
        <GoogleMark />
        Continue with Google
      </button>
      <p class="or">or</p>
    </Show>
  );

  /** Route the next sign-in step. DONE needs nothing: the Hub event takes over. */
  const handle = async ({ nextStep }: SignInOutput) => {
    switch (nextStep.signInStep) {
      case "DONE":
        return;
      case "CONFIRM_SIGN_IN_WITH_TOTP_CODE":
        return go("totp");
      case "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED":
        setPassword("");
        return go("newPassword", `Welcome. Choose a password of your own. ${PASSWORD_HINT}`);
      case "CONFIRM_SIGN_UP":
        await resendSignUpCode({ username: address() });
        return go("confirmSignUp", "Verify your email first. We sent a new code.");
      case "RESET_PASSWORD":
        return go("forgot", "Reset your password to continue.");
      case "CONTINUE_SIGN_IN_WITH_FIRST_FACTOR_SELECTION":
        throw new Error("No passkey on this account yet. Sign in with your password, then add one.");
      default:
        throw new Error(`Unsupported sign-in step: ${nextStep.signInStep}`);
    }
  };

  return (
    <Switch>
      <Match when={screen() === "signIn"}>
        <Card
          title="Sign in"
          submit="Sign in"
          notice={notice()}
          onSubmit={async () => handle(await signIn({ username: address(), password: password() }))}
          footer={
            <>
              {link("Use a passkey", "passkey")}
              {link("Forgot password?", "forgot")}
              {link("Create account", "signUp")}
            </>
          }
        >
          {google()}
          <Field label="Email" type="email" value={email()} onChange={setEmail} autocomplete="username webauthn" />
          <Field label="Password" type="password" value={password()} onChange={setPassword} autocomplete="current-password" />
        </Card>
      </Match>

      <Match when={screen() === "passkey"}>
        <Card
          title="Sign in with a passkey"
          submit="Continue"
          notice={notice()}
          onSubmit={async () =>
            handle(
              await signIn({
                username: address(),
                options: { authFlowType: "USER_AUTH", preferredChallenge: "WEB_AUTHN" },
              }),
            )
          }
          footer={link("Use a password", "signIn")}
        >
          <Field label="Email" type="email" value={email()} onChange={setEmail} autocomplete="username webauthn" />
        </Card>
      </Match>

      <Match when={screen() === "totp"}>
        <Card
          title="Authenticator code"
          submit="Verify"
          notice="Enter the 6-digit code from your authenticator app."
          onSubmit={async () => handle(await confirmSignIn({ challengeResponse: code().trim() }))}
          footer={link("Back", "signIn")}
        >
          <Field label="Code" value={code()} onChange={setCode} autocomplete="one-time-code" inputmode="numeric" />
        </Card>
      </Match>

      <Match when={screen() === "newPassword"}>
        <Card
          title="Choose your password"
          submit="Save and sign in"
          notice={notice()}
          onSubmit={async () => handle(await confirmSignIn({ challengeResponse: password() }))}
          footer={link("Back", "signIn")}
        >
          <Field label="New password" type="password" value={password()} onChange={setPassword} autocomplete="new-password" />
        </Card>
      </Match>

      <Match when={screen() === "signUp" && props.signUpsClosed}>
        <div class="card">
          <h2>New accounts are closed</h2>
          <p class="notice">
            This Stephen isn't taking sign-ups. Ask whoever runs it to invite you. If you have an account, sign in as usual.
          </p>
          <p class="notice">
            Is it yours? Run <code>bun run ops invite</code> with your email address, in the <code>infra</code> folder.
          </p>
          <div class="footer">{link("Back to sign in", "signIn")}</div>
        </div>
      </Match>

      <Match when={screen() === "signUp"}>
        <Card
          title="Create account"
          submit="Create account"
          onSubmit={async () => {
            await signUp({
              username: address(),
              password: password(),
              options: { userAttributes: { email: address() }, autoSignIn: true },
            }).catch((e) => {
              throw new Error(refusal(errorText(e)) ?? errorText(e));
            });
            go("confirmSignUp", `We emailed a code to ${address()}.`);
          }}
          footer={link("Have an account? Sign in", "signIn")}
        >
          {google()}
          <Field label="Email" type="email" value={email()} onChange={setEmail} autocomplete="username" />
          <Field label="Password" type="password" value={password()} onChange={setPassword} autocomplete="new-password" />
          <p class="notice">{PASSWORD_HINT}</p>
          <p class="notice">
            <a href={PRIVACY_URL} target="_blank" rel="noopener">
              Privacy: what Stephen stores
            </a>
          </p>
        </Card>
      </Match>

      <Match when={screen() === "confirmSignUp"}>
        <Card
          title="Verify email"
          submit="Verify"
          notice={notice()}
          onSubmit={async () => {
            const { nextStep } = await confirmSignUp({ username: address(), confirmationCode: code().trim() });
            if (nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN") return handle(await autoSignIn());
            go("signIn", "Email verified. Sign in.");
          }}
          footer={
            <>
              <button
                type="button"
                class="link"
                onClick={() => resendSignUpCode({ username: address() }).then(() => setNotice("New code sent."))}
              >
                Resend code
              </button>
              {link("Back", "signIn")}
            </>
          }
        >
          <Field label="Code" value={code()} onChange={setCode} autocomplete="one-time-code" inputmode="numeric" />
        </Card>
      </Match>

      <Match when={screen() === "forgot"}>
        <Card
          title="Reset password"
          submit="Send code"
          notice={notice()}
          onSubmit={async () => {
            await resetPassword({ username: address() });
            go("reset", `If ${address()} has an account, we emailed it a code.`);
          }}
          footer={link("Back", "signIn")}
        >
          <Field label="Email" type="email" value={email()} onChange={setEmail} autocomplete="username" />
        </Card>
      </Match>

      <Match when={screen() === "reset"}>
        <Card
          title="Choose a new password"
          submit="Reset password"
          notice={notice() ?? PASSWORD_HINT}
          onSubmit={async () => {
            await confirmResetPassword({ username: address(), confirmationCode: code().trim(), newPassword: password() });
            setPassword("");
            go("signIn", "Password changed. Sign in.");
          }}
          footer={link("Back", "signIn")}
        >
          <Field label="Code" value={code()} onChange={setCode} autocomplete="one-time-code" inputmode="numeric" />
          <Field label="New password" type="password" value={password()} onChange={setPassword} autocomplete="new-password" />
        </Card>
      </Match>
    </Switch>
  );
}

/** Google's own mark, in its colours, as its branding rules ask. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
