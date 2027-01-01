import { afterEach, beforeEach, expect, test } from "bun:test";
import { sharedGate, sharedBlockers, filterShared, describeChange, readSharedHash, sharedGroups, sharedHash, watchShared } from "../src/data/shared";
import type { SharedProject, SharedTask } from "../src/data/types";

const task = (id: string, status: SharedTask["status"], trackId: string | null = null, updatedAt = "2026-01-01") => ({ id, status, trackId, updatedAt }) as SharedTask;
const project = (tasks: SharedTask[], version = 1) =>
  ({ project: { name: "P" }, tracks: [{ id: "a", name: "A" }, { id: "b", name: "B" }], milestones: [], tasks, version }) as unknown as SharedProject;

test("open work goes by track, and the rest folds away", () => {
  const got = sharedGroups(project([task("1", "doing", "b"), task("2", "ready"), task("3", "later", "a"), task("4", "done", "b", "2026-01-02"), task("5", "done", null, "2026-01-03")]));
  expect(got.map((g) => [g.name, g.tasks.map((t) => t.id).join(), g.folded])).toEqual([
    ["B", "1", false],
    ["No track", "2", false],
    ["Later", "3", true],
    ["Done", "5,4", true],
  ]);
  expect(sharedGroups(project([task("1", "ready")]))[0].name).toBe("Tasks");
});

/** The browser and server that watchShared needs. */
let sockets: { url: string; onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void; close(): void; send(): void }[];
let asked: string[];
let version: number;
let up: boolean;
let shown: number[];
let gone: number;
let stop: () => void;
const real = { document: globalThis.document, window: globalThis.window, WebSocket: globalThis.WebSocket };
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

beforeEach(async () => {
  [sockets, asked, version, up, shown, gone] = [[], [], 1, true, [], 0];
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    window: new EventTarget(),
    WebSocket: class {
      onclose?: () => void;
      constructor(public url: string) {
        sockets.push(this as never);
      }
      send() {}
      close() {
        this.onclose?.();
      }
    },
  });
  const call = async (method: string, path: string) => {
    asked.push(`${method} ${path}`);
    if (!up) throw Object.assign(new Error("not found"), { status: 404 });
    if (path === "/shared/project") return project([], version);
    return path === "/shared/ticket" ? { url: "wss://x/live", ticket: "t", version } : { version };
  };
  stop = watchShared("pvs_x", { show: (p) => shown.push(p.version!), gone: () => gone++, failed: () => {}, waking: () => {} }, call as never);
  await settle();
});
afterEach(() => {
  stop();
  Object.assign(globalThis, real);
});

test("a viewer only ever GETs, and reads again when told of a new version", async () => {
  expect(shown).toEqual([1]);
  expect(sockets[0].url).toBe("wss://x/live?ticket=t");
  sockets[0].onmessage!({ data: '{"v":1}' });
  await settle();
  expect(shown).toEqual([1]);
  version = 2;
  sockets[0].onmessage!({ data: '{"v":2}' });
  await settle();
  expect(shown).toEqual([1, 2]);
  expect(asked.every((a) => a.startsWith("GET /shared/"))).toBe(true);
});

test("when the link stops working the page says so and asks no more", async () => {
  up = false;
  sockets[0].onmessage!({ data: '{"v":2}' });
  await settle();
  expect(gone).toBe(1);
  const n = asked.length;
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(asked.length).toBe(n);
});

test("history describes public changes in reader language", () => {
  expect(describeChange({ at: "", action: "changed", fields: [
    { name: "status", value: "needs_you" }, { name: "doneWhen", value: null },
  ] })).toBe("Changed · Waiting, done-when checks");
});

test("reader filters intersect, include no milestone and clear without changing the project", () => {
  const a = { ...task("a", "needs_you"), priority: "high", milestoneId: null } as SharedTask;
  const tasks = [a, { ...a, milestoneId: "m" }, { ...a, priority: "low" as const }, { ...a, status: "done" as const }];
  expect(filterShared(tasks, "needs_you", "high", "none")).toEqual([a]);
  expect(filterShared(tasks, "", "", "m")).toEqual([tasks[1]]);
  expect(filterShared(tasks, "", "", "")).toHaveLength(4);
});

test("a label filter matches in any case and joins the others", () => {
  const a = { ...task("a", "ready"), labels: ["Web", "docs"] } as SharedTask;
  const b = { ...task("b", "done"), labels: ["web"] } as SharedTask;
  const c = { ...task("c", "ready"), labels: [] as string[] } as SharedTask;
  expect(filterShared([a, b, c], "", "", "", "web")).toEqual([a, b]);
  expect(filterShared([a, b, c], "ready", "", "", "web")).toEqual([a]);
});

test("a share link carries its label after the token", () => {
  expect(sharedHash("pvs_1", "")).toBe("#pvs_1");
  for (const label of ["", "web", "docs & help", "50%+#=ไทย"]) {
    expect(readSharedHash(sharedHash("pvs_1", label))).toEqual({ token: "pvs_1", label });
  }
});

test("explicit grouping keeps finished and unassigned readers' tasks in their groups", () => {
  const p = project([{ ...task("1", "done", "b"), milestoneId: "m" }, task("2", "later")]);
  p.milestones.push({ id: "m", name: "Launch", state: "done", due: null });
  expect(sharedGroups(p, "milestone").map((g) => [g.name, g.tasks[0].id])).toEqual([["Launch", "1"], ["No milestone", "2"]]);
  expect(sharedGroups(p, "track").map((g) => g.name)).toEqual(["B", "No track"]);
});

test("blockers resolve only inside the share, independently of list filters", () => {
  const first = { ...task("1", "doing"), key: "A-1" };
  const second = { ...task("2", "ready"), blockedBy: ["OTHER-1", first.key] };
  expect(sharedBlockers(second, new Map([[first.key, first]]))).toEqual([first]);
});

test("shared diagrams use visible blockers before evidence and omit closed tasks", () => {
  const first = { ...task("1", "doing"), key: "A-1" };
  const t = { ...task("2", "ready"), blockedBy: ["A-1"], doneWhen: [{ text: "Checked", evidence: "test" }] };
  expect(sharedGate(t, new Map([[first.key, first]]))).toEqual({ to: "start", items: [{ name: "A-1", state: "now" }] });
  expect(sharedGate(t, new Map())).toEqual({ to: "close", items: [{ name: "Checked", state: "in" }] });
  expect(sharedGate({ ...t, status: "done" }, new Map())).toBeNull();
});
