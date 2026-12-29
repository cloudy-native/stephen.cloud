// Run against the local Vite server (no Cognito), with PLAYWRIGHT and CHROME as in reader-check.mjs.
import assert from "node:assert/strict";
import { launch, URL_ } from "./doc-demo.mjs";

const browser = await launch();
try {
  for (const mode of ["resume", "pending", "fast", "error"]) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    // Choose the API repository before the local entry point imports Workspace.
    await page.route((url) => url.pathname === "/src/main.tsx", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `
        import { useBackend } from "/src/data/backend.ts";
        useBackend({ kind: "api", token: async () => "fixture" });
        ${await response.text()}` });
    });
    let attempts = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/snapshot") {
        attempts++;
        if (mode === "resume" && attempts === 1)
          return route.fulfill({ status: 503, headers: { "retry-after": "1" } });
        if (mode !== "fast") await gate;
        if (mode === "error") return route.fulfill({ status: 500, json: { message: "Fixture failed" } });
        return route.fulfill({ json: {
          me: "me", users: [{ id: "me", name: "Test", initials: "T", timeZone: "UTC" }],
          projects: [], tracks: [], milestones: [], places: [], artifacts: [], issues: [],
        } });
      }
      if (path === "/api/today") return route.fulfill({ json: { day: new Date().toISOString().slice(0, 10), items: [] } });
      return route.fulfill({ status: 204 });
    });
    const dialog = page.getByRole("alertdialog");
    const requested = page.waitForRequest("**/api/snapshot", { timeout: 10000 });
    await page.goto(URL_);
    await requested;
    if (mode !== "fast") {
      await dialog.waitFor({ timeout: 6000 });
      assert.match(await dialog.innerText(), mode === "resume" ? /database paused/ : /still loading/);
      assert.equal(await page.getByText("Loading…", { exact: true }).count(), 0);
      release();
    }
    const result = mode === "error" ? page.getByText("Fixture failed") : page.getByRole("navigation", { name: "App" });
    await result.waitFor({ timeout: 5000 });
    assert.equal(await dialog.count(), 0);
    assert.equal(attempts, mode === "resume" ? 2 : 1);
    console.log(mode, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
