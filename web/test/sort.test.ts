import { expect, test } from "bun:test";
import { SORTS, sortTasks, type Sort } from "../src/data/sort";
import type { Issue } from "../src/data/types";

const a = { summary: "Task 12", status: "doing", priority: "low", createdAt: "2026-11-01", updatedAt: "2026-12-01" } as Issue;
const b = { summary: "task 2", status: "ready", priority: "high", createdAt: "2026-11-02", updatedAt: "2026-12-02" } as Issue;

test("every order but the project's own and the oldest first puts b before a, without changing the list", () => {
  const tasks = [a, b];
  for (const by of Object.keys(SORTS) as Sort[]) {
    expect(sortTasks(tasks, by)).toEqual(["", "createdOld", "updatedOld"].includes(by) ? [a, b] : [b, a]);
  }
  expect(sortTasks([b, a], "createdOld")).toEqual([a, b]);
  expect(sortTasks([b, a], "updatedOld")).toEqual([a, b]);
  expect(tasks).toEqual([a, b]);
});

test("equal tasks keep their order, and a missing date doesn't break it", () => {
  const c = { ...b, priority: a.priority };
  expect(sortTasks([a, c], "priority")).toEqual([a, c]);
  expect(sortTasks([{ ...a, createdAt: undefined as never }, b], "created")[0]).toBe(b);
});
