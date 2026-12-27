import { boardCells, boardStatuses } from "../data/readerBoard";
import { GateDiagram, GateJoin, GateKey } from "./Gates";
import { awaited, checked } from "../data/gates";
import { PRIORITIES, STATUSES } from "../data/types";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { SITE_URL } from "../../../site";
import { sharedGate, sharedBlockers, filterShared, describeChange, readerStatus, type SharedChange, sharedGroups, watchShared } from "../data/shared";
import type { SharedProject, SharedTask } from "../data/types";
import { createApiCaller } from "../data/http";
import { readerSort } from "../data/readerSort";
import { Logo } from "../Logo";
import { ProjBadge, StagePill, TypeIcon } from "./bits";
import { Markdown } from "./Markdown";
import "./app.css";
import "./pivot.css";
import "./shared.css";

/** What someone with a share link sees: one project, to read. It knows nothing of the workspace or its store. */
export function Shared() {
  const [data, setData] = createSignal<SharedProject | null>(null);
  const [state, setState] = createSignal<"loading" | "waking" | "gone" | "failed" | "ready">("loading");
  onSettled(() => {
    const robots = document.createElement("meta");
    Object.assign(robots, { name: "robots", content: "noindex" });
    document.head.append(robots);
    // Another link pasted over this one.
    const again = () => location.reload();
    addEventListener("hashchange", again);
    const stop = watchShared(location.hash.slice(1), {
      show: (p) => {
        document.title = `${p.project.name} · Stephen`;
        setData(p);
        setState("ready");
      },
      gone: () => {
        document.title = "Stephen";
        setData(null);
        setState("gone");
      },
      failed: () => void setState("failed"),
      waking: (on) => void (!data() && setState(on ? "waking" : "loading")),
    });
    return () => {
      stop();
      removeEventListener("hashchange", again);
    };
  });
  const said = () =>
    ({
      loading: "Loading…",
      waking: "Waking Stephen. This takes about 15 seconds.",
      gone: "This link doesn't work. It may have ended or been removed. Ask whoever sent it for a new one.",
      failed: "Couldn't load the project. Try again in a minute.",
      ready: "",
    })[state()];
  return (
    <main class="shared">
      <Show when={data()} fallback={<p class="sharednote" role="status">{said()}</p>}>
        {(d) => <SharedView data={d()} />}
      </Show>
      <footer class="muted small">
        <Logo size={14} />
        <span>
          Shared with{" "}
          <a href={SITE_URL} target="_blank" rel="noopener">
            Stephen
          </a>
        </span>
      </footer>
    </main>
  );
}

function SharedView(props: { data: SharedProject }) {
  const [board, setBoard] = createSignal(false);
  const [order, setOrder] = createSignal("default");
  const p = () => props.data.project;
  const [trail, setTrail] = createSignal<string[]>([]);
  const selected = () => trail().at(-1);
  const index = createMemo(() => new Map(props.data.tasks.map((t) => [t.key, t])));
  const current = () => props.data.tasks.find((t) => t.id === selected());
  const [status, setStatus] = createSignal("");
  const [priority, setPriority] = createSignal("");
  const [milestone, setMilestone] = createSignal("");
  const filtered = () => status() || priority() || milestone();
  const tasks = createMemo(() => filterShared(props.data.tasks, status(), priority(), milestone()));
  const [by, setBy] = createSignal("default");
  const groups = createMemo(() => sharedGroups({ ...props.data, tasks: tasks() }, by()));
  const columns = createMemo(() => boardStatuses(tasks(), status()));
  const milestones = () => props.data.milestones.filter((m) => m.state === "open");
  return (
    <>
      <header>
        <ProjBadge project={p()} size="lg" />
        <h1>{p().name}</h1>
        <StagePill stage={p().stage} />
        <span class="spacer" />
        <div class="readerSwitch" role="group" aria-label="View">
          <button class="btn" aria-pressed={board() ? "false" : "true"} onClick={() => setBoard(false)}>List</button>
          <button class="btn" aria-pressed={board() ? "true" : "false"} onClick={() => setBoard(true)}>Board</button>
        </div>
        <label class="small">Sort by{" "}
          <select value={order()} onChange={(e) => setOrder(e.currentTarget.value)}>
            <option value="default">Default order</option>
            <option value="priority">Priority, highest first</option>
            <option value="status">Status</option>
            <option value="title">Title, A–Z</option>
            <option value="updated">Recently updated</option>
          </select>
        </label>
        <span class="muted small">Read only</span>
      </header>
      <Show when={milestones().length}>
        <p class="muted small">
          Next: {milestones().map((m) => (m.due ? `${m.name} (${m.due})` : m.name)).join(" · ")}
        </p>
      </Show>
      <div class="readerFilters" role="group" aria-label="Filter tasks">
        <label>Status
          <select value={status()} onChange={(e) => setStatus(e.currentTarget.value)}>
            <option value="">All statuses</option>
            <For each={STATUSES}>{(s) => <option value={s}>{readerStatus(s)}</option>}</For>
          </select>
        </label>
        <label>Priority
          <select value={priority()} onChange={(e) => setPriority(e.currentTarget.value)}>
            <option value="">All priorities</option>
            <For each={PRIORITIES}>{(p) => <option value={p}>{p[0]!.toUpperCase() + p.slice(1)}</option>}</For>
          </select>
        </label>
        <label>Milestone
          <select value={milestone()} onChange={(e) => setMilestone(e.currentTarget.value)}>
            <option value="">All milestones</option>
            <option value="none">No milestone</option>
            <For each={props.data.milestones}>{(m) => <option value={m.id}>{m.name}</option>}</For>
          </select>
        </label>
        <label>Group by
          <select value={by()} onChange={(e) => setBy(e.currentTarget.value)}>
            <option value="default">Open work first</option>
            <option value="track">Track</option>
            <option value="milestone">Milestone</option>
          </select>
        </label>
        <Show when={filtered()}>
          <button class="btn" onClick={() => { setStatus(""); setPriority(""); setMilestone(""); }}>Clear filters</button>
        </Show>
        <span class="muted small" role="status">{tasks().length} of {props.data.tasks.length}</span>
      </div>
      <For each={groups()} keyed={(g) => by() + g.id} fallback={<p class="muted">{filtered() ? "No matching tasks." : "No tasks yet."}</p>}>
        {(g) => (
          <details class="box" open={board() || !!filtered() || !g().folded}>
            <summary>
              <h2>{g().name}</h2> <span class="count">{g().tasks.length}</span>
            </summary>
            <Show when={board()} fallback={
              <ul class="sharedlist">
                <For each={readerSort(g().tasks, order())} keyed={(t) => t.id}>
                  {(t) => (
                    <li>
                      <button class="readerRow" onClick={() => setTrail([t().id])} aria-haspopup="dialog">
                        <TypeIcon type={t().type} />
                        <span class="key">{t().key}</span>
                        <span class="summary" title={t().summary}>{t().summary}</span>
                        <span class="readerGate"><GateDiagram reader gate={sharedGate(t(), index())} /></span>
                        <span class={`lozenge st-${t().status}`}>{readerStatus(t().status)}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            }>
              <div class="readerBoard" role="region" aria-label={g().name} tabindex="0">
                <For each={boardCells(readerSort(g().tasks, order()), columns())} keyed={(c) => c.status}>
                  {(cell) => (
                    <section class="readerLane">
                      <h3>
                        <span class={`lozenge st-${cell().status}`}>{readerStatus(cell().status)}</span>
                        <span class="count">{cell().tasks.length}</span>
                      </h3>
                      <For each={cell().tasks} keyed={(t) => t.id}>
                        {(t) => (
                          <button class="bcard" aria-haspopup="dialog" draggable="false" onClick={() => setTrail([t().id])}>
                            <span class="readerCardKey"><TypeIcon type={t().type} /> {t().key} · {t().priority}</span>
                            <span>{t().summary}</span>
                            <GateDiagram reader gate={sharedGate(t(), index())} />
                          </button>
                        )}
                      </For>
                    </section>
                  )}
                </For>
              </div>
            </Show>
          </details>
        )}
      </For>
      <Show when={tasks().some((t) => sharedGate(t, index()))}><GateKey reader /></Show>
      <Show when={current()}>
        {(task) => <Task task={task()} data={props.data} blockers={sharedBlockers(task(), index())}
          open={(id) => setTrail([...trail(), id])}
          back={trail().length > 1 ? () => setTrail(trail().slice(0, -1)) : undefined}
          close={() => setTrail([])} />}
      </Show>
    </>
  );
}

function Task(props: { task: SharedTask; data: SharedProject; blockers: SharedTask[]; open: (id: string) => void; back?: () => void; close: () => void }) {
  const t = () => props.task;
  let blockers!: HTMLUListElement;
  let checks!: HTMLUListElement;
  const evidence = () => checked(t()).map((item) => item.state);
  let drawer!: HTMLDialogElement;
  onSettled(() => {
    drawer.showModal();
    return () => drawer.close();
  });
  const [history, setHistory] = createSignal<SharedChange[] | "failed" | null>(null);
  const read = createApiCaller({ token: async () => location.hash.slice(1) });
  createEffect(
    () => [t().id, t().updatedAt] as const,
    ([id]) => {
      let active = true;
      setHistory(null);
      drawer.scrollTop = 0;
      void read<SharedChange[]>("GET", `/shared/history/${id}`).then(
        (entries) => { if (active) setHistory(entries); },
        () => { if (active) setHistory("failed"); },
      );
      return () => { active = false; };
    },
  );
  return (
    <dialog ref={drawer} class="panel readerDrawer" aria-labelledby="readerTitle" onCancel={props.close}>
      <div class="readerHead">
        <Show when={props.back}><button class="link" onClick={() => props.back?.()}>Back</button></Show>
        <strong>{t().key}</strong>
        <span class={`lozenge st-${t().status}`}>{readerStatus(t().status)}</span>
        <span class="spacer" />
        <span class="muted small">Read only</span>
        <button class="btn" onClick={props.close}>Close</button>
      </div>
      <h2 id="readerTitle">{t().summary}</h2>
        <div class="sharedtask">
          <p class="muted small">
            {[
              `${t().priority[0]!.toUpperCase()}${t().priority.slice(1)} priority`,
              t().type === "bug" ? "Bug" : "Task",
              props.data.tracks.find((k) => k.id === t().trackId)?.name,
              props.data.milestones.find((m) => m.id === t().milestoneId)?.name,
              "Updated " + new Date(t().updatedAt).toLocaleString(),
              ...t().labels,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Show when={t().description}>
            <Markdown text={t().description} />
          </Show>
          <Show when={props.blockers.length}>
            <h3>Blocked by</h3>
            <div class="gated">
              <ul ref={blockers}>
                <For each={props.blockers} keyed={(b) => b.id}>
                  {(b) => (
                    <li>
                      <button class="link readerBlock" onClick={() => props.open(b().id)}>
                        {b().key} {b().summary}
                      </button>{" "}
                      <span class={`lozenge st-${b().status}`}>{readerStatus(b().status)}</span>
                    </li>
                  )}
                </For>
              </ul>
              <GateJoin to="start" states={awaited(props.blockers).map((item) => item.state)} open={false} list={() => blockers} />
            </div>
          </Show>
          <Show when={t().doneWhen.length}>
            <h3>Done when</h3>
            <div class="gated">
              <ul ref={checks}>
                <For each={t().doneWhen} keyed={false}>
                  {(c) => (
                    <li>
                      {c().evidence ? "✓" : "○"} {c().text}
                      <Show when={c().evidence}>{(e) => <Markdown class="muted small" text={e()} />}</Show>
                    </li>
                  )}
                </For>
              </ul>
              <GateJoin to="close" states={evidence()} open={evidence().every((s) => s === "in")} list={() => checks} />
            </div>
          </Show>
          <Show when={t().links.length}>
            <h3>Links</h3>
            <ul>
              <For each={t().links}>
                {(l) => (
                  <li>
                    <a href={l.url} target="_blank" rel="noopener noreferrer">
                      {l.title || l.url}
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={t().resolution}>
            <h3>Outcome</h3>
            <Markdown text={t().resolution} />
          </Show>
          <h3>History</h3>
          <Show when={history()} fallback={<p role="status">Loading history…</p>}>
            {(events) => (
              <ul>
                <For each={Array.isArray(events()) ? events() as SharedChange[] : []}
                  fallback={<li>{events() === "failed" ? "Couldn’t load history." : "No changes recorded."}</li>}>
                  {(event) => (
                    <li>
                      <time class="muted small" datetime={event.at}>{new Date(event.at).toLocaleString()}</time>
                      <div>{describeChange(event)}</div>
                    </li>
                  )}
                </For>
              </ul>
            )}
          </Show>
        </div>
    </dialog>
  );
}
