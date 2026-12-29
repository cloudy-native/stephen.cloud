import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { readBuild } from "../lib/build";

it("names the commit and its date, and says if the checkout has other changes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "build-"));
  assert.equal(readBuild(dir), undefined, "no git here");
  const env = { ...process.env, GIT_COMMITTER_DATE: "2026-12-29T21:24:49+07:00" };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { env, encoding: "utf8" }).trim();
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "one");
  const commit = git("rev-parse", "HEAD");
  assert.deepEqual(readBuild(dir), { commit, date: "2026-12-29T14:24:49Z" });
  writeFileSync(path.join(dir, "new.txt"), "x");
  assert.equal(readBuild(dir)?.commit, `${commit}-dirty`);
});
