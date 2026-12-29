import { execFileSync } from "node:child_process";

/** The commit that is being deployed, which `/info` shows. */
export interface Build {
  /** Its full hash, with "-dirty" after it if the checkout had other changes. */
  commit: string;
  /** When it was committed, in UTC. Not when it was deployed: that would make every `cdk diff` show a change. */
  date: string;
}

/** Undefined outside a git checkout, such as a downloaded copy of the source. */
export function readBuild(dir: string): Build | undefined {
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const [hash, seconds] = git("log", "-1", "--format=%H %ct").split(" ");
    return {
      commit: git("status", "--porcelain") ? `${hash}-dirty` : hash,
      date: new Date(Number(seconds) * 1000).toISOString().replace(".000", ""),
    };
  } catch {
    return undefined;
  }
}
