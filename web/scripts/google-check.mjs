// Google sign-in in a browser, with a stand-in for Cognito and Google. After bun run build in web, run with PLAYWRIGHT and
// CHROME as in doc-shots.mjs. SHOTS=<folder> also keeps pictures of the sign-in screens.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch } from "./doc-demo.mjs";

const APP = "https://app.example.com";
const AUTH = "https://auth.app.example.com";
const EMAIL = "ann@example.com";
const ASK = `${APP}/oauth/authorize?client_id=${"c".repeat(900)}&state=s%2F1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb`;
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const jwt = (claims) => `${b64({ alg: "none" })}.${b64({ sub: "1", iat: now, exp: now + 3600, ...claims })}.x`;
const go = (url) => ({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(url)})</script>` });

const browser = await launch();
/** A tab on a stack whose Cognito answers a sign-in with `error`, makes the account, or shows Google's page and waits (`stay`). */
async function tab({ error, stay, signUps = "open", width = 1000 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 760 } });
  page.setDefaultTimeout(5000);
  const seen = { authorize: [], logout: 0 };
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const q = url.searchParams;
    if (url.origin === AUTH && url.pathname === "/oauth2/authorize") {
      seen.authorize.push(q);
      if (stay) return route.fulfill({ contentType: "text/html", body: "Choose an account" });
      const back = new URLSearchParams(error ? { error: "invalid_request", error_description: error } : { code: "code-1" });
      back.set("state", q.get("state"));
      return route.fulfill(go(`${q.get("redirect_uri")}?${back}`));
    }
    if (url.origin === AUTH && url.pathname === "/oauth2/token") {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const sent = new URLSearchParams(req.postData());
      const challenge = createHash("sha256").update(sent.get("code_verifier")).digest("base64url");
      assert.equal(challenge, seen.authorize.at(-1).get("code_challenge"));
      const username = "google_123";
      return route.fulfill({
        headers: cors,
        json: {
          access_token: jwt({ username, client_id: "client", token_use: "access" }),
          id_token: jwt({ "cognito:username": username, email: EMAIL, identities: [{ providerName: "Google", userId: "123" }] }),
          refresh_token: "refresh",
          token_type: "Bearer",
          expires_in: 3600,
        },
      });
    }
    if (url.origin === AUTH && url.pathname === "/logout") {
      seen.logout++;
      return route.fulfill(go(q.get("logout_uri")));
    }
    if (url.origin !== APP) return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: {} });
    if (url.pathname === "/config.json") {
      return route.fulfill({
        json: { data: "api", region: "us-east-1", userPoolId: "us-east-1_x", userPoolClientId: "client", signUps, authDomain: AUTH.slice(8), providers: ["Google"] },
      });
    }
    if (url.pathname === "/api/oauth/authorize") return route.fulfill({ json: { name: "Claude", host: "claude.ai", local: false, write: true } });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 500, json: { error: "not here" } });
    const file = fileURLToPath(new URL(`../dist${url.pathname}`, import.meta.url));
    return route.fulfill({ path: url.pathname.includes(".") && existsSync(file) ? file : fileURLToPath(new URL("../dist/index.html", import.meta.url)) });
  });
  return { page, seen };
}
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const google = (page) => page.getByRole("button", { name: "Continue with Google" });

try {
  {
    // An agent's request: to Google, back to the request, signed in; then "Use another account" comes back to it too.
    const { page, seen } = await tab();
    await page.goto(ASK);
    await google(page).click();
    await page.getByRole("heading", { name: "Let Claude use your Stephen?" }).waitFor();
    assert.equal(page.url(), ASK);
    await page.getByText(EMAIL).waitFor();
    const [q] = seen.authorize;
    const asked = Object.fromEntries(["identity_provider", "response_type", "scope", "prompt", "code_challenge_method", "redirect_uri"].map((k) => [k, q.get(k)]));
    assert.deepEqual(asked, {
      identity_provider: "Google", response_type: "code", scope: "openid email", prompt: "select_account",
      code_challenge_method: "S256", redirect_uri: `${APP}/oauth/callback`,
    });
    await page.getByRole("button", { name: "Use another account" }).click();
    await google(page).waitFor();
    assert.equal(seen.logout, 1);
    assert.equal(page.url(), ASK);
    // Leaving a sign-in half way must not send a later visit anywhere.
    await page.goto(APP);
    await google(page).waitFor();
    assert.equal(page.url(), `${APP}/`);
  }
  for (const [error, tell] of [
    ["PreSignUp failed with error You already have an account with this email. Sign in the way you did before.. ", "Sign in the way you did before."],
    ["PreSignUp failed with error New accounts are closed.. ", "New accounts are closed."],
    ["Call 555-0100", "Google sign-in didn't finish. Try again."],
  ]) {
    const { page } = await tab({ error });
    await page.goto(APP);
    await google(page).click();
    await page.getByText(tell).waitFor();
    assert.equal(page.url(), `${APP}/`);
    assert.equal(await page.getByText("555-0100").count(), 0);
    if (tell.startsWith("Sign in the way")) await shot(page, "refused");
  }
  {
    // The way back without the way out, as when a phone opens it in another browser.
    const { page } = await tab();
    await page.goto(`${APP}/oauth/callback?code=x&state=y`);
    await page.getByText("Google sign-in didn't finish").waitFor();
    assert.equal(page.url(), `${APP}/`);
  }
  {
    // Changing one's mind at Google.
    const { page } = await tab({ stay: true });
    await page.goto(APP);
    await google(page).click();
    await page.getByText("Choose an account").waitFor();
    await page.goBack();
    await google(page).waitFor();
    await page.goto(APP);
    await google(page).waitFor();
  }
  for (const width of [1000, 390]) {
    const { page } = await tab({ width });
    await page.goto(APP);
    await google(page).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, `sign-in-${width}`);
    await page.locator(".card .footer").getByRole("button", { name: "Create account" }).click();
    await google(page).waitFor();
    await shot(page, `sign-up-${width}`);
  }
  console.log("Google sign-in works against the stand-in");
} finally {
  await browser.close();
}
