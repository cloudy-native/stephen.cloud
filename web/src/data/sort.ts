import { PRIORITIES, STATUSES, type Issue } from "./types";

/** "" is the project's own order, the one that dragging changes. */
export const SORTS = {
  "": "Project order",
  created: "Newest first",
  createdOld: "Oldest first",
  updated: "Recently updated",
  updatedOld: "Least recently updated",
  priority: "Priority, highest first",
  status: "Status",
  title: "Title, A–Z",
} as const;
export type Sort = keyof typeof SORTS;

type Sortable = Pick<Issue, "summary" | "status" | "priority" | "createdAt" | "updatedAt">;

// Times are ISO in UTC, so they compare as text. One can be missing while a new version is being deployed.
const time = (field: "createdAt" | "updatedAt") => (a: Sortable, b: Sortable) => (a[field] ?? "").localeCompare(b[field] ?? "");
const created = time("createdAt");
const updated = time("updatedAt");

const COMPARE: Record<Exclude<Sort, "">, (a: Sortable, b: Sortable) => number> = {
  created: (a, b) => created(b, a),
  createdOld: created,
  updated: (a, b) => updated(b, a),
  updatedOld: updated,
  priority: (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority),
  status: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status),
  title: (a, b) => a.summary.localeCompare(b.summary, undefined, { numeric: true, sensitivity: "base" }),
};

/** A sorted copy. Equal tasks keep the order they came in. */
export const sortTasks = <T extends Sortable>(tasks: readonly T[], by: Sort): T[] => (by ? [...tasks].sort(COMPARE[by]) : [...tasks]);
