import { fieldOf, type FieldName } from "./fields";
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
type Fixed = keyof typeof SORTS;
/** One of those, or a field of the tasks: "down:Likes" is the highest or latest first. */
export type Sort = Fixed | `up:${string}` | `down:${string}`;

/** The field a list is sorted by, if it is one. */
export const sortField = (by: Sort): string | undefined => /^(?:up|down):(.+)$/s.exec(by)?.[1];

/** The menu: the usual orders, then two for each field. */
export const sortOptions = (fields: readonly FieldName[]): [Sort, string][] => [
  ...(Object.entries(SORTS) as [Sort, string][]),
  ...fields.flatMap(({ name, type }): [Sort, string][] => [
    [`down:${name}`, `${name}, ${type === "date" ? "newest" : "highest"} first`],
    [`up:${name}`, `${name}, ${type === "date" ? "oldest" : "lowest"} first`],
  ]),
];

type Sortable = Pick<Issue, "summary" | "status" | "priority" | "createdAt" | "updatedAt" | "fields">;

// Times are ISO in UTC, so they compare as text. One can be missing while a new version is being deployed.
const time = (field: "createdAt" | "updatedAt") => (a: Sortable, b: Sortable) => (a[field] ?? "").localeCompare(b[field] ?? "");
const created = time("createdAt");
const updated = time("updatedAt");

const COMPARE: Record<Exclude<Fixed, "">, (a: Sortable, b: Sortable) => number> = {
  created: (a, b) => created(b, a),
  createdOld: created,
  updated: (a, b) => updated(b, a),
  updatedOld: updated,
  priority: (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority),
  status: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status),
  title: (a, b) => a.summary.localeCompare(b.summary, undefined, { numeric: true, sensitivity: "base" }),
};

/** Tasks without the field come last, whichever way. Under one name, numbers come before dates. */
const byField = (name: string, up: boolean) => (a: Sortable, b: Sortable) => {
  const [x, y] = [fieldOf(a, name), fieldOf(b, name)];
  if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
  if (typeof x !== typeof y) return typeof x === "number" ? -1 : 1;
  return (x < y ? -1 : x > y ? 1 : 0) * (up ? 1 : -1);
};

/** A sorted copy. Equal tasks keep the order they came in. */
export const sortTasks = <T extends Sortable>(tasks: readonly T[], by: Sort): T[] => {
  const field = sortField(by);
  if (field) return [...tasks].sort(byField(field, by.startsWith("up:")));
  return by ? [...tasks].sort(COMPARE[by as Exclude<Fixed, "">]) : [...tasks];
};
