/**
 * Signing in with Google (docs/design/accounts.md): the app leaves for Google by way of Cognito, and comes back to
 * CALLBACK with a code or an error. Signing out goes by way of Cognito too, and comes back to SIGNED_OUT.
 */
export const CALLBACK = "/oauth/callback";
export const SIGNED_OUT = "/oauth/signed-out";

const KEY = "stephen.return";

/** Before leaving: the page to come back to, such as an agent's request for access. Kept in this tab alone. */
export function rememberPage(): void {
  sessionStorage.setItem(KEY, location.pathname + location.search + location.hash);
}

/** That page, once; Home if there is none. */
export function pageBefore(): string {
  const page = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  // A path of this app: "//elsewhere" would be another site.
  return page && /^\/(?!\/)/.test(page) ? page : "/";
}

/** What services/signup says when it refuses an account, and what to tell the person. */
export const REFUSALS: [says: string, tell: string][] = [
  ["You already have an account with this email", "You already have an account with this email. Sign in the way you did before."],
  ["New accounts are closed", "New accounts are closed. Ask whoever runs this Stephen to invite you."],
  ["This email address isn't verified", "Google hasn't verified your email address. Verify it with Google, or use another account."],
  ["Write the email address in small letters", "Write the email address in small letters."],
];

/** The refusal in Cognito's error text, if it is one. Cognito puts words of its own around it. */
export const refusal = (text: string): string | undefined => REFUSALS.find(([says]) => text.includes(says))?.[1];

/** Why coming back from Google didn't sign anyone in. The address bar's own words are never shown: anyone can write them. */
export const whyNot = (search: string): string =>
  refusal(new URLSearchParams(search).get("error_description") ?? "") ?? "Google sign-in didn't finish. Try again.";

/** The provider an ID token's owner signs in with, or undefined for an account with a password or passkey. */
export function providerOf(claims: Record<string, unknown> | undefined): string | undefined {
  const [first] = Array.isArray(claims?.identities) ? claims.identities : [];
  return typeof first?.providerName === "string" ? first.providerName : undefined;
}
