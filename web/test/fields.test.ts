import { expect, test } from "bun:test";
import { fieldNames, mergeFields, undoFields } from "../src/data/fields";
import { applyIssue } from "../src/data/rules";
import { sortOptions, sortTasks } from "../src/data/sort";
import type { Issue } from "../src/data/types";

const task = (summary: string, fields?: Issue["fields"]) => ({ summary, fields }) as Issue;

test("a patch changes only the fields it names, in any case, and null removes one", () => {
  const cur = { Likes: 3, Uploaded: "2026-12-20" };
  expect(mergeFields(cur, { likes: 4 })).toEqual({ likes: 4, Uploaded: "2026-12-20" });
  expect(mergeFields(cur, { LIKES: null })).toEqual({ Uploaded: "2026-12-20" });
  expect(cur).toEqual({ Likes: 3, Uploaded: "2026-12-20" });
  const r = applyIssue({ status: "ready", fields: cur } as unknown as Issue, { fields: { Likes: null } });
  expect("next" in r && r.next.fields).toEqual({ Uploaded: "2026-12-20" });
});

test("undo puts back what was there, whatever was added, changed, removed or respelled", () => {
  const prev = { Likes: 3, Uploaded: "2026-12-20" };
  for (const patch of [{ New: 1 }, { Likes: 9 }, { Uploaded: null }, { likes: 5 }]) {
    const next = mergeFields(prev, patch);
    expect(mergeFields(next, undoFields(prev, next))).toEqual(prev);
  }
  // A field another session changed meanwhile is left alone.
  expect(undoFields(prev, { ...prev, Likes: 9 })).toEqual({ Likes: 3 });
});

test("tasks sort by a field both ways, as numbers and dates, and those without it come last", () => {
  const all = [task("none"), task("9", { "Stayed %": 9 }), task("100", { "stayed %": 100 }), task("41", { "Stayed %": 41.5 })];
  const names = (by: Parameters<typeof sortTasks>[1]) => sortTasks(all, by).map((t) => t.summary);
  expect(names("down:Stayed %")).toEqual(["100", "41", "9", "none"]);
  expect(names("up:Stayed %")).toEqual(["9", "41", "100", "none"]);
  const days = [task("old", { Up: "2025-12-31" }), task("new", { Up: "2026-01-01" })];
  expect(sortTasks(days, "down:Up").map((t) => t.summary)).toEqual(["new", "old"]);
});

test("the sort menu offers each field once, in words that fit its type", () => {
  const all = [task("a", { Uploaded: "2026-12-20", Likes: 1 }), task("b", { uploaded: "2026-12-21" }), task("c")];
  const names = fieldNames(all);
  expect(fieldNames([...all].reverse())).toEqual(names);
  expect(names).toEqual([{ name: "Likes", type: "number" }, { name: "Uploaded", type: "date" }]);
  expect(sortOptions(names).slice(-4)).toEqual([
    ["down:Likes", "Likes, highest first"],
    ["up:Likes", "Likes, lowest first"],
    ["down:Uploaded", "Uploaded, newest first"],
    ["up:Uploaded", "Uploaded, oldest first"],
  ]);
});
