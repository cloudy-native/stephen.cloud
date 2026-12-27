import { expect, test } from "bun:test";
import { fullBuild } from "./ci";

test("reader PRs with docs and website changes only need the web checks", () => {
  expect(fullBuild("pull_request", ["web/src/app/Shared.tsx", "docs/tasks.md", "website/src/index.ts"])).toBe(false);
});

test("main, unknown events and missing diffs always run the full build", () => {
  for (const event of ["push", "", "workflow_dispatch"]) {
    expect(fullBuild(event, ["web/index.html"])).toBe(true);
  }
  expect(fullBuild("pull_request", [])).toBe(true);
});

test("mixed changes and moves out of server paths keep the full build", () => {
  for (const path of ["services/api/src/main.rs", "services/db/seed/demo.json", "infra/bin/pivot.ts", ".github/workflows/ci.yml", ".bun-version", "site.ts", "web-old/a", "scripts/ci.ts"]) {
    expect(fullBuild("pull_request", [path, "web/new file.ts"])).toBe(true);
  }
});
