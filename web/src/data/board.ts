import { sortTasks, type Sort } from "./sort";
import { FLOW, type Issue, type Status } from "./types";

/** Board lane: one per shown track or milestone, "" for neither, "*" for everything (ungrouped). */
export interface Lane {
  key: string;
  name: string;
  cells: Record<Status, Issue[]>;
}

const DONE_SHOWN = 15;

/** One lane, its cards by status. Done shows only the first 15, latest first unless another order is asked for. */
export function lane(key: string, name: string, issues: readonly Issue[], sort: Sort = ""): Lane {
  const cells = Object.fromEntries(FLOW.map((s) => [s, sortTasks(issues.filter((i) => i.status === s), sort || (s === "done" ? "updated" : ""))])) as Record<Status, Issue[]>;
  cells.done = cells.done.slice(0, DONE_SHOWN);
  return { key, name, cells };
}

/**
 * A lane for each group, then one for tasks in none. `groupOf` is a task's group, or null; a task whose group has
 * no lane is left out. An empty lane is a place to drop a card, but with a filter on it only hides what was asked for.
 */
export function groupLanes(groups: readonly { id: string; name: string }[], issues: readonly Issue[], groupOf: (i: Issue) => string | null, none: string, filtering: boolean, sort: Sort = ""): Lane[] {
  const lanes = [...groups.map((g) => lane(g.id, g.name, issues.filter((i) => groupOf(i) === g.id), sort)), lane("", none, issues.filter((i) => groupOf(i) === null), sort)];
  return filtering ? lanes.filter((l) => FLOW.some((s) => l.cells[s].length)) : lanes;
}
