import { awaited, checked, type Gate } from "./gates";
import { same } from "./filter";
import { isOpen, STATUS_LABEL } from "./types";
import { type ApiCall, createApiCaller } from "./http";
import { startLive } from "./live";
import { retrying } from "./retry";
import type { SharedProject, SharedTask } from "./types";

/** The project behind a share link (services/api/src/shares.rs): reading it, following it, and laying it out. */

/** What stands after the # of a share link: its token, then the label to show. */
export function readSharedHash(hash: string): { token: string; label: string } {
  const [token, ...rest] = hash.replace(/^#/, "").split("&");
  return { token: token!, label: new URLSearchParams(rest.join("&")).get("label") ?? "" };
}

/** The label goes after the # too, so that no server sees it. */
export const sharedHash = (token: string, label: string) => `#${token}${label ? `&${new URLSearchParams({ label })}` : ""}`;

const missing = (e: unknown) => (e as { status?: number })?.status === 404;

export interface Watcher {
  show(p: SharedProject): void;
  /** The link was removed, has ended, or never was one. */
  gone(): void;
  /** Nothing to show, and the server doesn't answer. */
  failed(e: unknown): void;
  waking(on: boolean): void;
}

/** Load the project and keep it current until the link stops working. */
export function watchShared(token: string, w: Watcher, call: ApiCall = createApiCaller({ token: async () => token, onWaking: w.waking })): () => void {
  let have: number | null | undefined;
  let turn = 0;
  let stopped = false;
  let stopLive = () => {};
  const stop = () => {
    stopped = true;
    stopLive();
  };
  const end = () => {
    if (stopped) return;
    stop();
    w.gone();
  };
  const read = <T>(path: string): Promise<T> =>
    call<T>("GET", `/shared/${path}`).catch((e) => {
      if (missing(e)) end();
      throw e;
    });
  const load = () => {
    const mine = ++turn;
    const wanted = () => !stopped && mine === turn;
    return retrying(() => (wanted() ? read<SharedProject>("project") : Promise.reject(new Error("Not needed"))), wanted).then(
      (p) => {
        if (!wanted()) return;
        have = p.version;
        w.show(p);
      },
      (e) => void (wanted() && have === undefined && w.failed(e)),
    );
  };
  void load().then(() => {
    if (stopped || have === undefined) return;
    stopLive = startLive({
      // A link may only GET, also for its ticket.
      call: <T>(method: string) => read<T>(method === "POST" ? "ticket" : "version"),
      onVersion: (v) => void (v !== have && load()),
    });
  });
  return stop;
}

export interface Group {
  id: string;
  name: string;
  tasks: SharedTask[];
  /** Out of the way until asked for. */
  folded: boolean;
}

/** Open work by track, in order; then Later, Done (newest first) and Dropped. */
export function sharedGroups(p: SharedProject, by = "default"): Group[] {
  if (by === "track" || by === "milestone") {
    const field = by === "track" ? "trackId" : "milestoneId";
    const options = by === "track" ? p.tracks : p.milestones;
    const groups = new Map<string, Group>();
    for (const { id, name } of options) groups.set(id, { id, name, tasks: [], folded: false });
    const rest: Group = { id: "", name: `No ${by}`, tasks: [], folded: false };
    for (const task of p.tasks) (groups.get(task[field] ?? "") ?? rest).tasks.push(task);
    return [...groups.values(), rest].filter((g) => g.tasks.length);
  }
  const now = p.tasks.filter((t) => !["later", "done", "dropped"].includes(t.status));
  const tracks = p.tracks.map((k) => ({ id: k.id, name: k.name, tasks: now.filter((t) => t.trackId === k.id), folded: false })).filter((g) => g.tasks.length);
  const rest = { id: "", name: tracks.length ? "No track" : "Tasks", tasks: now.filter((t) => !tracks.some((g) => g.id === t.trackId)), folded: false };
  const byStatus = (status: string, name: string) => ({ id: status, name, tasks: p.tasks.filter((t) => t.status === status), folded: true });
  const done = byStatus("done", "Done");
  done.tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return [...tracks, rest, byStatus("later", "Later"), done, byStatus("dropped", "Dropped")].filter((g) => g.tasks.length);
}

export const readerStatus = (status: SharedTask["status"]) => status === "needs_you" ? "Waiting" : STATUS_LABEL[status];

export interface SharedChange {
  at: string;
  action: string;
  fields: { name: string; value: string | null }[];
}

export function describeChange(event: SharedChange) {
  const fields = event.fields.map(({ name, value }) => {
    if (name === "status" && value) return readerStatus(value as SharedTask["status"]);
    if (name === "doneWhen") return "done-when checks";
    return value ? `${name} → ${value}` : name;
  });
  return [event.action[0]!.toUpperCase() + event.action.slice(1), fields.join(", ")].join(" · ");
}

export function filterShared(tasks: SharedTask[], status: string, priority: string, milestone: string, label = "") {
  return tasks.filter((t) =>
    (!status || t.status === status) &&
    (!priority || t.priority === priority) &&
    (!milestone || (t.milestoneId ?? "none") === milestone) &&
    (!label || t.labels.some((l) => same(l, label)))
  );
}

/** Resolve keys against the entire share, even when the list is filtered. */
export function sharedBlockers(task: SharedTask, index: Map<string, SharedTask>) {
  return task.blockedBy.flatMap((key) => index.get(key) ?? []);
}

export function sharedGate(task: SharedTask, index: Map<string, SharedTask>): Gate | null {
  if (!isOpen(task.status)) return null;
  const blockers = awaited(sharedBlockers(task, index));
  if (blockers.length) return { to: "start", items: blockers };
  return task.doneWhen.length ? { to: "close", items: checked(task) } : null;
}
