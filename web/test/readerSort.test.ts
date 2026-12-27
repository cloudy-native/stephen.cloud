import { expect, test } from "bun:test";
import { readerSort } from "../src/data/readerSort";
import type { SharedTask } from "../src/data/types";

test("reader sorting stays local, stable and reversible", () => {
  const a = { summary: "Task 12", status: "doing", priority: "low", updatedAt: "2026-12-01" } as SharedTask;
  const b = { summary: "task 2", status: "ready", priority: "high", updatedAt: "2026-12-02" } as SharedTask;
  const tasks = [a, b];
  for (const order of ["title", "priority", "status", "updated"]) {
    expect(readerSort(tasks, order)).toEqual([b, a]);
  }
  expect(readerSort(tasks, "default")).toEqual([a, b]);
  const c = { ...b, priority: a.priority };
  expect(readerSort([a, c], "priority")).toEqual([a, c]);
});
