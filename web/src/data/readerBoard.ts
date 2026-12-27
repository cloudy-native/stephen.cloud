import { FLOW, STATUSES, type SharedTask, type Status } from "./types";

export function boardStatuses(tasks: SharedTask[], selected: string) {
  return STATUSES.filter((s) => selected ? selected === s : FLOW.includes(s) || tasks.some((t) => t.status === s));
}

export function boardCells(tasks: SharedTask[], columns: Status[]) {
  return columns.map((status) => ({ status, tasks: tasks.filter((t) => t.status === status) }));
}
