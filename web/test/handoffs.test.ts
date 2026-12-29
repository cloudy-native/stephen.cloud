import { expect, test } from "bun:test";
import { handoffLabel } from "../src/data/handoffs";

test("Today distinguishes the direction of a follow-up from a shared PR", () => {
  expect(handoffLabel({ kind: "after", key: "TIDE-1" })).toBe("Follows TIDE-1");
  expect(handoffLabel({ kind: "next", key: "TIDE-2" })).toBe("Fast follow TIDE-2");
  expect(handoffLabel({ kind: "sharedPr", key: "TIDE-3" })).toBe("Shares PR with TIDE-3");
});
