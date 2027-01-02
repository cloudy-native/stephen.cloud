import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pageBefore, providerOf, REFUSALS, refusal, rememberPage, whyNot } from "../src/auth/google";

const saved = { sessionStorage: globalThis.sessionStorage, location: globalThis.location };
afterEach(() => void Object.assign(globalThis, saved));

function browser(at: string) {
  const kept = new Map<string, string>();
  const u = new URL(at, "https://app.example.com");
  Object.assign(globalThis, {
    location: { pathname: u.pathname, search: u.search, hash: u.hash },
    sessionStorage: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
}

test("an agent's request for access survives the trip to Google, once", () => {
  const page = "/oauth/authorize?client_id=abc&state=a%2Fb&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb";
  browser(page);
  rememberPage();
  expect(pageBefore()).toBe(page);
  expect(pageBefore()).toBe("/");
});

test("never goes to another site", () => {
  browser("/");
  for (const bad of ["//evil.example", "https://evil.example", "javascript:alert(1)"]) {
    sessionStorage.setItem("stephen.return", bad);
    expect(pageBefore()).toBe("/");
  }
});

test("knows every refusal that services/signup makes, by its words", () => {
  const lambda = readFileSync(path.join(import.meta.dir, "../../services/signup/src/main.rs"), "utf8");
  const said = [...lambda.matchAll(/^const [A-Z]+: &str =\s*"([^"]+)";/gm)].map((m) => m[1]);
  expect(said.length).toBe(REFUSALS.length);
  for (const s of said) expect(refusal(`PreSignUp failed with error ${s}.`)).toBeDefined();
});

test("says why Google sign-in failed, but never in the address bar's own words", () => {
  const back = (error_description: string) => `?${new URLSearchParams({ error: "invalid_request", error_description })}`;
  expect(whyNot(back("PreSignUp failed with error You already have an account with this email. Sign in the way you did before.. "))).toBe(
    "You already have an account with this email. Sign in the way you did before.",
  );
  expect(whyNot(back("Call 555-0100 to unlock your account"))).toBe("Google sign-in didn't finish. Try again.");
  expect(whyNot("?error=access_denied")).toBe("Google sign-in didn't finish. Try again.");
});

test("tells a Google account from one with a password", () => {
  expect(providerOf({ identities: [{ providerName: "Google", userId: "1" }] })).toBe("Google");
  expect(providerOf({ email: "a@example.com" })).toBeUndefined();
  expect(providerOf(undefined)).toBeUndefined();
});
