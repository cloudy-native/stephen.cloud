// Run from Codex when this chat started before Stephen's tools were available.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const reads = ["plan_day", "standup", "whats_next"];

export async function readPlan(call, threadId, wait = sleep) {
  for (const delay of [0, 500, 1000, 2000, 4000, 8000]) {
    if (delay) await wait(delay);
    const { data } = await call("mcpServerStatus/list", { threadId, serverName: "pivot" });
    const server = data.find(s => s.name === "pivot");
    if (reads.every(name => server?.tools?.[name])) return fetchPlan(call, threadId);
  }
  throw new Error("pivot did not expose all three planning tools. Check the connection with codex mcp list.");
}

// Never retry a tool call. Even plan_day without items can carry work forward.
async function fetchPlan(call, threadId) {
  const plan = {};
  for (const tool of reads) {
    const result = await call("mcpServer/tool/call", {
      threadId, server: "pivot", tool, arguments: tool === "whats_next" ? { limit: 15 } : {},
    });
    if (result.isError) throw new Error(tool + " failed");
    plan[tool] = result.structuredContent ?? JSON.parse(result.content[0].text);
  }
  return plan;
}

async function run() {
  const server = spawn("codex", ["app-server"], { stdio: ["pipe", "pipe", "ignore"] });
  const lines = createInterface({ input: server.stdout });
  const replies = lines[Symbol.asyncIterator]();
  let id = 0;
  function send(message) {
    server.stdin.write(JSON.stringify(message) + "\n");
  }
  async function call(method, params) {
    send({ id: ++id, method, params });
    while (true) {
      const { value, done } = await replies.next();
      if (done) throw new Error("Codex stopped during " + method);
      const reply = JSON.parse(value);
      if (reply.id !== id || reply.method) continue;
      if (reply.error) throw new Error(method + ": " + reply.error.message);
      return reply.result;
    }
  }

  let failure;
  function stop(error) {
    failure ??= error;
    lines.close();
    server.kill("SIGKILL");
  }
  server.on("error", stop);
  server.stdin.on("error", stop);
  const timer = setTimeout(() => stop(new Error("planning timed out after 60 seconds")), 60000);
  try {
    await call("initialize", { clientInfo: { name: "stephen_plan", version: "1" }, capabilities: { experimentalApi: true } });
    send({ method: "initialized" });
    const { thread } = await call("thread/start", { ephemeral: true });
    console.log(JSON.stringify(await readPlan(call, thread.id)));
  } catch (error) {
    throw failure ?? error;
  } finally {
    clearTimeout(timer);
    lines.close();
    server.stdin.end();
    server.kill();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(error => {
    console.error("Stephen MCP unavailable:", error.message);
    process.exitCode = 1;
  });
}
