// The lines beside Done when stay with their rows while files come and go.
// Run bun run dev --port 5199, then this with PLAYWRIGHT and CHROME as in doc-shots.mjs.
import assert from "node:assert/strict";
import { launch, openDemo, task } from "./doc-demo.mjs";

const browser = await launch();
try {
  for (const width of [1275, 390]) {
    const page = await openDemo(browser, { viewport: { width, height: 900 } });
    await task(page, "TIDE-1");
    const rows = page.locator(".donewhen .gated > ul > li");
    await rows.nth(1).waitFor();
    const files = (height) =>
      rows.first().evaluate((li, height) => {
        li.querySelector(".files")?.remove();
        if (height) li.insertAdjacentHTML("beforeend", `<ul class="files"><li style="height:${height}px">picture</li></ul>`);
      }, height);
    const lined = async (what) => {
      await page.waitForTimeout(200);
      const off = await page.locator(".donewhen .gated").evaluate((gated) => {
        const middle = (el) => (({ top, height }) => top + height / 2)(el.getBoundingClientRect());
        const [list, svg] = gated.children;
        const dots = [...svg.querySelectorAll(".gd")];
        return [...[...list.children].map((li, k) => middle(li) - middle(dots[k])), list.lastElementChild.getBoundingClientRect().bottom - svg.getBoundingClientRect().bottom];
      });
      assert(off.every((d) => Math.abs(d) < 1.5), `${width}px, ${what}: off by ${off.map(Math.round)}`);
    };
    await lined("no files");
    await files(240);
    await lined("a picture");
    await files(60);
    await lined("a smaller picture");
    await files(0);
    await lined("removed");
    await page.close();
  }
  console.log("The gate lines up with its rows.");
} finally {
  await browser.close();
}
