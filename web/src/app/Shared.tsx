import { BuildNotice } from "./BuildNotice";
import { watchBuild } from "../data/build";
import { boardCells, boardStatuses } from "../data/readerBoard";
import { GateDiagram, GateJoin, GateKey } from "./Gates";
import { awaited, checked } from "../data/gates";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { SITE_URL } from "../../../site";
import { isFiltering, matches, NO_FILTER, type Filter, type Names } from "../data/filter";
import { readSharedHash, sharedHash, sharedGate, sharedBlockers, describeChange, readerStatus, type SharedChange, sharedGroups, watchShared } from "../data/shared";
import type { SharedProject, SharedTask } from "../data/types";
import { createApiCaller } from "../data/http";
import { ReaderFields } from "./ReaderFields";
import { sortTasks, type Sort } from "../data/sort";
import { FilterBar } from "./FilterBar";
import { Logo } from "../Logo";
import { ClosePanel, ProjectTabs, PriorityIcon, ProjBadge, StagePill, TypeIcon } from "./bits";
import { Markdown } from "./Markdown";
import "./app.css";
import "./pivot.css";
import "./shared.css";

/** What someone with a share link sees: one project, to read. It knows nothing of the workspace or its store. */
export function Shared() {
  const [newBuild, setNewBuild] = createSignal<string | null>(null);
  const [data, setData] = createSignal<SharedProject | null>(null);
  const [state, setState] = createSignal<"loading" | "waking" | "gone" | "failed" | "ready">("loading");
  onSettled(() => {
    const robots = document.createElement("meta");
    Object.assign(robots, { name: "robots", content: "noindex" });
    document.head.append(robots);
    // Another link pasted over this one.
    const again = () => location.reload();
    addEventListener("hashchange", again);
    const unwatch = watchBuild(setNewBuild);
    const stop = watchShared(readSharedHash(location.hash).token, {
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
      unwatch();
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
      <div class="toasts" aria-live="polite">
        <BuildNotice build={newBuild()} dismiss={() => setNewBuild(null)} />
      </div>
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
  const [sort, setSort] = createSignal<Sort>("");
  const p = () => props.data.project;
  const [trail, setTrail] = createSignal<string[]>([]);
  const selected = () => trail().at(-1);
  const index = createMemo(() => new Map(props.data.tasks.map((t) => [t.key, t])));
  const current = () => props.data.tasks.find((t) => t.id === selected());
  const [filter, showFilter] = createSignal<Filter>({ ...NO_FILTER, label: readSharedHash(location.hash).label });
  // The label is kept in the address, so a filtered page can be passed on. This fires no hashchange, which would reload.
  const setFilter = (f: Filter) => {
    if (f.label !== filter().label) history.replaceState(history.state, "", sharedHash(readSharedHash(location.hash).token, f.label));
    showFilter(f);
  };
  const byId = <T extends { id: string }>(all: T[]) => Object.fromEntries(all.map((x) => [x.id, x]));
  const names = createMemo<Names>(() => ({ tracks: byId(props.data.tracks), milestones: byId(props.data.milestones) }));
  const filtered = () => isFiltering(filter());
  const tasks = createMemo(() => props.data.tasks.filter((t) => matches(t, filter(), names())));
  const [by, setBy] = createSignal("default");
  const groups = createMemo(() => sharedGroups({ ...props.data, tasks: tasks() }, by()));
  const columns = createMemo(() => boardStatuses(tasks(), filter().status));
  const milestones = () => props.data.milestones.filter((m) => m.state === "open");
  return (
    <>
      <header>
        <ProjBadge project={p()} size="lg" />
        <h1>{p().name}</h1>
        <StagePill stage={p().stage} />
        <span class="spacer" />
        <ProjectTabs tabs={[["work", "Tasks"], ["board", "Board"]] as const}
          active={board() ? "board" : "work"} open={(tab) => setBoard(tab === "board")} />
        <span class="muted small">Read only</span>
      </header>
      <Show when={milestones().length}>
        <p class="muted small">
          Next: {milestones().map((m) => (m.due ? `${m.name} (${m.due})` : m.name)).join(" · ")}
        </p>
      </Show>
      <div class="workbar">
        <FilterBar items={props.data.tasks} names={names()} filter={filter()} onChange={setFilter} sort={sort()} onSort={setSort} statusName={readerStatus}>
          <select class="groupby" aria-label="Group by" value={by()} onChange={(e) => setBy(e.currentTarget.value)}>
            <option value="default">Open work first</option>
            <option value="track">By track</option>
            <option value="milestone">By milestone</option>
          </select>
        </FilterBar>
        <span class="muted small" role="status">{tasks().length} of {props.data.tasks.length}</span>
      </div>
      <Show when={board()} fallback={
        <For each={groups()} keyed={(g) => by() + g.id} fallback={<p class="muted">{filtered() ? "No matching tasks." : "No tasks yet."}</p>}>
          {(g) => (
            <details class="box" open={filtered() || !g().folded}>
              <summary>
                <h2>{g().name}</h2> <span class="count">{g().tasks.length}</span>
              </summary>
              <ul class="sharedlist">
                <For each={sortTasks(g().tasks, sort())} keyed={(t) => t.id}>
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
            </details>
          )}
        </For>
      }>
        <div class="boardwrap readerBoard">
          <div class="board grouped" style={{ "--columns": columns().length }}>
            <div class="colheads">
              <For each={columns()}>
                {(status) => (
                  <header class={`sh-${status}`}>
                    {readerStatus(status)} <span class="count">{tasks().filter((t) => t.status === status).length}</span>
                  </header>
                )}
              </For>
            </div>
            <For each={groups()} keyed={(g) => by() + g.id} fallback={<p class="muted">No matching tasks.</p>}>
              {(g) => (
                <details class="lane" open>
                  <summary class="lanehead"><b class="ellipsis">{g().name}</b> <span class="count">{g().tasks.length}</span></summary>
                  <div class="lanecols">
                    <For each={boardCells(sortTasks(g().tasks, sort()), columns())} keyed={(c) => c.status}>
                      {(cell) => (
                        <div class={{ col: true, nocards: !cell().tasks.length }} data-status={readerStatus(cell().status)}>
                          <div class="colbody">
                            <For each={cell().tasks} keyed={(t) => t.id}>
                              {(t) => (
                                <button class="bcard" aria-haspopup="dialog" draggable="false" onClick={() => setTrail([t().id])}>
                                  <p>{t().summary}</p>
                                  <GateDiagram reader gate={sharedGate(t(), index())} />
                                  <footer>
                                    <TypeIcon type={t().type} />
                                    <span class="key">{t().key}</span>
                                    <span class="spacer" />
                                    <PriorityIcon priority={t().priority} />
                                  </footer>
                                </button>
                              )}
                            </For>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </details>
              )}
            </For>
          </div>
        </div>
      </Show>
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
  const read = createApiCaller({ token: async () => readSharedHash(location.hash).token });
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
        <ClosePanel close={props.close} />
      </div>
      <h2 id="readerTitle">{t().summary}</h2>
        <div class="sharedtask">
          <ReaderFields task={t()} data={props.data} />
          <Show when={t().description}>
            <h3>Description</h3>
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
