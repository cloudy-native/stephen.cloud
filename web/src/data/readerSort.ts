import { PRIORITIES, STATUSES, type SharedTask } from "./types";

/** Sort only this group. Equal values retain their original order. */
export function readerSort(tasks: SharedTask[], order: string) {
  switch (order) {
    case "priority":
      return [...tasks].sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
    case "status":
      return [...tasks].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status));
    case "title":
      return [...tasks].sort((a, b) => a.summary.localeCompare(b.summary, undefined, { numeric: true, sensitivity: "base" }));
    case "updated":
      return [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    default:
      return tasks;
  }
}
