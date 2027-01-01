import { expect, test } from "bun:test";
import { boardCells, boardStatuses } from "../src/data/readerBoard";
import { FLOW, STATUSES, type SharedTask } from "../src/data/types";

test("the shared board keeps workflow columns and shows Later and Dropped when needed", () => {
  const tasks = STATUSES.map((status) => ({ status }) as SharedTask);
  expect(boardStatuses([], "")).toEqual(FLOW);
  expect(boardStatuses(tasks, "")).toEqual(STATUSES);
  expect(boardStatuses(tasks, "needs_you")).toEqual(["needs_you"]);
  expect(boardStatuses([], "open")).toEqual(["ready", "doing", "needs_you", "verify"]);
  const second = { ...tasks[1], key: "T-2" };
  const cells = boardCells([second, ...tasks], STATUSES);
  expect(cells.flatMap((c) => c.tasks)).toHaveLength(tasks.length + 1);
  expect(cells.find((c) => c.status === "ready")?.tasks).toEqual([second, tasks[1]]);
});
