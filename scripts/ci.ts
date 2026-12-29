/** Only the synthetic PR merge commit has the base as its first parent. */
export function fullBuild(event: string, paths: string[]) {
  return event !== "pull_request" || !paths.length ||
    paths.some((path) => !/^(web|website|docs)\//.test(path));
}

if (import.meta.main) {
  const event = process.env.GITHUB_EVENT_NAME ?? "";
  let paths: string[] = [];
  if (event === "pull_request") {
    // Include both sides of renames and handle whitespace and newlines in filenames.
    const diff = Bun.spawnSync(["git", "diff", "--no-renames", "--name-only", "-z", "HEAD^1", "HEAD"]);
    if (diff.success) paths = diff.stdout.toString().split("\0").filter(Boolean);
  }
  console.log(`full=${fullBuild(event, paths)}`);
}
