import type { Issue, IssueType, Priority, Status } from "./types";
import { isOpen } from "./types";

/** What to show of a list of tasks; "" means any. */
export interface Filter {
  /** "open" is everything not done or dropped. */
  status: Status | "open" | "";
  type: IssueType | "";
  priority: Priority | "";
  /** A track's or milestone's name: projects each have their own, and the same name may recur. NONE is a task without one. */
  track: string;
  milestone: string;
  /** NONE is a task without labels. */
  label: string;
}

export const NO_FILTER: Filter = { status: "", type: "", priority: "", track: "", milestone: "", label: "" };

/** No name can be a space, since names are trimmed. */
export const NONE = " ";

/** What a filter needs of a task, so that it works on a shared one too. */
export type Filterable = Pick<Issue, "status" | "type" | "priority" | "trackId" | "milestoneId" | "labels">;

/** The names behind the ids on a task. */
export interface Names {
  tracks: Record<string, { name: string }>;
  milestones: Record<string, { name: string }>;
}

export const isFiltering = (f: Filter) => Object.values(f).some(Boolean);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const named = (id: string | null, all: Record<string, { name: string }>) => all[id ?? ""]?.name ?? "";
const nameFits = (name: string, wanted: string) => !wanted || (wanted === NONE ? !name : same(name, wanted));

/** Whether a task passes. Labels, track and milestone names match in any case. */
export function matches(i: Filterable, f: Filter, n: Names): boolean {
  if (f.status === "open" ? !isOpen(i.status) : f.status && i.status !== f.status) return false;
  if (f.type && i.type !== f.type) return false;
  if (f.priority && i.priority !== f.priority) return false;
  if (!nameFits(named(i.trackId, n.tracks), f.track) || !nameFits(named(i.milestoneId, n.milestones), f.milestone)) return false;
  return !f.label || (f.label === NONE ? !i.labels.length : i.labels.some((l) => same(l, f.label)));
}

/** Each name once, whatever its case, in order. */
const names = (all: string[]) => [...new Map(all.filter((x) => x.trim()).map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b));

/** The tracks, milestones and labels these tasks use. A choice already made stays, even when its last task is gone. */
export function choices(tasks: readonly Filterable[], f: Filter, n: Names) {
  return {
    tracks: names([...tasks.map((i) => named(i.trackId, n.tracks)), f.track]),
    milestones: names([...tasks.map((i) => named(i.milestoneId, n.milestones)), f.milestone]),
    labels: names([...tasks.flatMap((i) => i.labels), f.label]),
  };
}
