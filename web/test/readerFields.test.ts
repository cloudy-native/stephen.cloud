import { expect, test } from "bun:test";
import { readerFields } from "../src/data/readerFields";
import type { SharedProject, SharedTask } from "../src/data/types";

const data = {
  project: { name: "Project" }, tracks: [{ id: "t", name: "Web" }],
  milestones: [{ id: "m", name: "Launch", due: "2027-01-02", state: "done" }],
} as SharedProject;
const task = { trackId: "t", milestoneId: "m", createdAt: "2026-01-01", updatedAt: "2026-12-28" } as SharedTask;

test("the drawer resolves names and dates from visible fields", () => {
  expect(readerFields(data, task)).toEqual({
    project: "Project", track: "Web", milestone: "Launch", state: "done", due: "2027-01-02",
    created: "2026-01-01", updated: task.updatedAt,
  });
});

test("missing assignments never show stale values or raw IDs", () => {
  const fields = readerFields(data, { ...task, milestoneId: null, trackId: "missing" });
  expect(fields.track).toBe("No track");
  expect(fields.milestone).toBe("No milestone");
  expect(fields.due).toBeUndefined();
});
