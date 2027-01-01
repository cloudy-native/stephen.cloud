import type { Filter } from "./filter";
import { FLOW, isOpen, STATUSES, type SharedTask, type Status } from "./types";

export function boardStatuses(tasks: SharedTask[], selected: Filter["status"]) {
  const shown = selected === "open" ? STATUSES.filter(isOpen) : STATUSES;
  return shown.filter((s) => selected && selected !== "open" ? selected === s : FLOW.includes(s) || tasks.some((t) => t.status === s));
}

export function boardCells(tasks: SharedTask[], columns: Status[]) {
  return columns.map((status) => ({ status, tasks: tasks.filter((t) => t.status === status) }));
}
