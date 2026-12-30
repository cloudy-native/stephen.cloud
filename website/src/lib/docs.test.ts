import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { TASKS } from "../../scripts/case-tasks";
import { CASES, file, pictures } from "../../scripts/cases";
import * as day from "../../scripts/day";
import { DOCS, renderDoc, siteLink, slug, svgSize } from "./docs";
import { MOVED } from "./moved";

describe("docs links", () => {
  test("go to the matching page, or to the repo for anything else", () => {
    expect(siteLink("agents.md#connect-an-agent")).toBe("/docs/agents/#connect-an-agent");
    expect(siteLink("../skills")).toBe("/skills/");
    expect(siteLink("../CHANGELOG.md")).toBe("/releases/");
    expect(siteLink("../README.md#commands")).toEndWith("/blob/main/README.md#commands");
    expect(siteLink("https://bun.sh")).toBe("https://bun.sh");
  });
  test("work from nested chapters too", () => {
    expect(siteLink("../install.md", "docs/design")).toBe("/docs/install/");
    expect(siteLink("../../LICENSE", "docs/design")).toEndWith("/blob/main/LICENSE");
  });
  test("fail the build when the file is gone", () => {
    expect(() => siteLink("nope.md")).toThrow("missing file");
  });
  test("pictures get an address and a size, including architecture diagrams", () => {
    const { html } = renderDoc("design/app.md");
    expect(html).toMatch(/<img width="600" height="\d+" loading="lazy" src="\/docs\/images\/app-parts\.svg"/);
    expect(html).toContain('/docs/images/app-workspaces.svg');
    expect(html).toContain('id="secure-by-design"');
    expect(html).toContain('id="keeping-workspaces-apart"');
    expect(svgSize('<svg viewBox="0 0 480 500">')).toEqual([480, 500]);
  });
  test("section ids follow GitHub's rule", () => {
    expect(slug("claude.ai (web, mobile, Claude Desktop)")).toBe("claudeai-web-mobile-claude-desktop");
  });
  test("nested design chapters resolve sibling docs, source files and diagrams", () => {
    const page = DOCS.find((d) => d.file === "design/app.md")!;
    expect(siteLink("design/app.md")).toBe(page.href);
    const { html, sections } = renderDoc(page.file);
    expect(html).toContain('href="/docs/agent-tools/"');
    expect(html).toContain('/blob/main/web/src/app/store.ts"');
    expect(html).toMatch(/<img width="600" height="\d+" loading="lazy" src="\/docs\/images\/app-race\.svg"/);
    expect(html).not.toContain('src="../images/');
    for (const { id } of sections) expect(html).toContain(`<h2 id="${id}">`);
  });
});

describe("docs pages", () => {
  const ids = (href: string) => [...renderDoc(DOCS.find((d) => d.href === href)!.file).html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  test("an old section leads to one that exists, and hides none that is still there", () => {
    for (const [page, sections] of Object.entries(MOVED)) {
      const here = ids(page);
      for (const [old, to] of Object.entries(sections)) {
        expect(here).not.toContain(old);
        const [href, id] = to.split("#");
        if (id) expect(ids(href)).toContain(id);
        else expect(DOCS.map((d) => d.href)).toContain(href);
      }
    }
  });
  test("each drawing of a use case is up to date, and has a step in the text for each box", () => {
    const { html } = renderDoc("github-cases.md");
    for (const [name, svg] of pictures()) {
      expect(readFileSync(file(name), "utf8"), `run "bun scripts/cases.ts" in website/`).toBe(svg);
      expect(html).toContain(`case-${name}.svg`);
    }
    for (const [name, steps] of Object.entries(CASES)) {
      const after = html.slice(html.indexOf(`case-${name}.svg`));
      const list = after.slice(after.indexOf("<ol>"), after.indexOf("</ol>"));
      expect([...list.matchAll(/<li><b class="who (\w+)">/g)].map((m) => m[1])).toEqual(steps.map((s) => s.who));
      for (const g of TASKS[name] ?? []) expect(g.step).toBeLessThanOrEqual(steps.length);
    }
  });
  test("the drawing of what to type is up to date, and is on the first docs page and the home page", () => {
    const home = readFileSync("src/pages/index.astro", "utf8");
    for (const [name, svg] of day.pictures()) {
      expect(readFileSync(day.file(name), "utf8"), `run "bun scripts/day.ts" in website/`).toBe(svg);
      expect(renderDoc("guide.md").html).toContain(`/docs/images/${name}.svg`);
      const [w, h] = svgSize(svg);
      expect(home).toContain(`/docs/images/${name}.svg" width="${w}" height="${h}"`);
    }
  });
  test("a picture for phones has a size of its own", () => {
    expect(renderDoc("github-cases.md").html).toMatch(/<source width="520" height="\d+" media="[^"]+" srcset="\/docs\/images\/case-merge-phone\.svg">/);
  });
});
