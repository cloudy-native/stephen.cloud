import { expect, test } from "bun:test";
import { bySession, few } from "../src/data/few";
import type { Session } from "../src/data/types";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));

test("a long list shows ten, and the row just added", () => {
  expect(few(rows(10))).toHaveLength(10);
  expect(few(rows(14)).map((x) => x.id)).toEqual(rows(10).map((x) => x.id));
  expect(few(rows(14), "12").at(-1)?.id).toBe("12");
  expect(few(rows(14), "3")).toHaveLength(10);
});

test("active sessions come first, whenever they started", () => {
  const s = (id: string, endedAt: string | null, state?: Session["state"]) => ({ id, endedAt, state }) as Session;
  const names = (list: Session[]) => bySession(list).map((g) => [g.name, ...g.items.map((x) => x.id)]);
  expect(names([s("new", "x", "wrapped"), s("quiet", null, "stopped"), s("old", null, "running")])).toEqual([["Active", "old"], ["Earlier", "new", "quiet"]]);
  // The offline demo keeps no state.
  expect(names([s("a", "x"), s("b", null)])).toEqual([["Active", "b"], ["Earlier", "a"]]);
  expect(names([])).toEqual([]);
});
