// After bun run build in web, run with PLAYWRIGHT and CHROME as in doc-shots.mjs.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { launch } from "./doc-demo.mjs";

const tasks = ["ready", "doing", "needs_you", "verify", "done", "later", "dropped"].map((status, i) => ({
  id: String(i), key: `PIVO-${i}`, status, type: "task", priority: "high", summary: "Review the release checklist",
  trackId: "web", milestoneId: i ? null : "m", labels: i ? ["reader"] : ["reader", "docs & help"], description: "Read the notes.",
  doneWhen: [{ text: "Tests pass", evidence: null }], blockedBy: [], links: [], fields: i % 2 ? { "Stayed %": i * 10 } : {}, createdAt: `2026-12-0${i + 1}T01:00:00Z`, updatedAt: `2026-12-2${9 - i}T01:00:00Z`,
}));
const project = {
  project: { name: "stephen.cloud", stage: "building", short: "PV", color: "#7048e8" },
  tracks: [{ id: "web", name: "Web" }], milestones: [{ id: "m", name: "Launch", state: "open" }], tasks, version: null,
};
const browser = await launch();
try {
  for (const width of [1275, 768, 640, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(4000);
    let build = 1;
    await page.route("**/*", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/index.html") {
        return route.fulfill({ contentType: "text/html", body: `<script src="/assets/new-${build}.js"></script>` });
      }
      if (pathname.startsWith("/api/")) {
        assert.equal(route.request().method(), "GET");
        return route.fulfill({ json: pathname.endsWith("/project") ? project : [] });
      }
      const file = pathname === "/shared" ? "index.html" : pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL("../dist/" + file, import.meta.url)) });
    });
    await page.goto("http://localhost/shared#pvs_fixture");
    const tabs = page.getByRole("navigation", { name: "Project view" });
    await tabs.getByText("Board").click();
    await page.getByLabel("Group by").selectOption("track");
    const cards = page.locator(".bcard");
    await cards.first().waitFor();
    assert.equal(await cards.count(), tasks.length);
    assert.equal(await tabs.locator(".on").textContent(), "Board");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert(await page.locator(".board, .lanecols, .lane, .col").evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)));
    assert.equal(await cards.first().evaluate((el) => el.draggable), false);
    // Created and updated run opposite ways in these tasks.
    await page.getByLabel("Sort by").selectOption("created");
    await tabs.getByText("Tasks").click();
    const firstKey = page.locator(".readerRow .key").first();
    assert.equal(await firstKey.textContent(), "PIVO-6");
    await page.getByLabel("Sort by").selectOption("updated");
    assert.equal(await firstKey.textContent(), "PIVO-0");
    await page.getByLabel("Sort by").selectOption({ label: "Stayed %, highest first" });
    assert.equal(await firstKey.textContent(), "PIVO-5");
    assert.equal(await page.getByLabel("Sort by").inputValue(), "down:Stayed %");
    await page.getByLabel("Sort by").selectOption("updated");
    await page.getByLabel("Milestone", { exact: true }).selectOption({ label: "No milestone" });
    await page.getByText(`${tasks.length - 1} of ${tasks.length}`).waitFor();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await tabs.getByText("Board").click();
    await cards.first().press("Enter");
    const drawer = page.getByRole("dialog");
    await drawer.locator("button.ghost.iconbtn[aria-label=Close]").click();
    await tabs.getByText("Tasks").click();
    await page.locator(".readerRow").first().waitFor();
    // Simulate returning to a visible share after a deployment.
    const checkBuild = async () => {
      await page.clock.setFixedTime(new Date(Date.now() + build * 120_000));
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText("A new version of Stephen is ready.").waitFor();
    };
    await checkBuild();
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await page.locator(".toast").waitFor({ state: "hidden" });
    build++;
    await checkBuild();
    await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reload" }).click()]);
    assert.equal(page.url(), "http://localhost/shared#pvs_fixture");
    await tabs.waitFor();
    // A label filter is kept in the address, and opens from it.
    const label = page.getByLabel("Label", { exact: true });
    await label.selectOption("docs & help");
    assert.equal(page.url(), "http://localhost/shared#pvs_fixture&label=docs+%26+help");
    await page.reload();
    await page.getByText(`1 of ${tasks.length}`).waitFor();
    assert.equal(await label.inputValue(), "docs & help");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${width}.png` });
    await page.getByRole("button", { name: "Clear filters" }).click();
    assert.equal(page.url(), "http://localhost/shared#pvs_fixture");
    await page.close();
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
