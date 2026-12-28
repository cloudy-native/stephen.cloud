import assert from "node:assert/strict";
import test from "node:test";
import { readPlan } from "./read-plan.mjs";

const ready = { name: "pivot", tools: { plan_day: {}, standup: {}, whats_next: {} } };
function client(statuses, fail) {
  const calls = [], waits = [];
  const run = () => readPlan(async (method, params) => {
    assert.equal(params.threadId, "thread");
    if (method === "mcpServerStatus/list") {
      assert.equal(params.serverName, "pivot");
      return { data: statuses.shift() ?? [] };
    }
    assert.equal(method, "mcpServer/tool/call");
    assert.equal(params.server, "pivot");
    calls.push([params.tool, params.arguments]);
    if (fail === params.tool) return { isError: true };
    return { content: [{ text: JSON.stringify({ related: [params.tool] }) }] };
  }, "thread", ms => waits.push(ms));
  return { calls, waits, run };
}

for (const [name, pending] of [
  ["warm", []],
  ["idle with delayed discovery", [[], [{ ...ready, name: "other" }], [{ name: "pivot", tools: { plan_day: {} } }]]],
]) {
  test(name, async () => {
    const { run, calls, waits } = client([...pending, [ready]]);
    const result = await run();
    assert.equal(waits.length, pending.length);
    assert.deepEqual(calls, [["plan_day", {}], ["standup", {}], ["whats_next", { limit: 15 }]]);
    assert.deepEqual(result.plan_day.related, ["plan_day"]);
  });
}

test("unavailable server stops before any planning calls", async () => {
  const { run, waits, calls } = client([]);
  await assert.rejects(run, /pivot did not expose/);
  assert.equal(waits.length, 5);
  assert.deepEqual(calls, []);
});

test("failure after plan_day never replays it", async () => {
  const { run, calls } = client([[ready]], "standup");
  await assert.rejects(run, /standup failed/);
  assert.deepEqual(calls, [["plan_day", {}], ["standup", {}]]);
});
