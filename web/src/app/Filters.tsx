import { createMemo, createSignal, For, Show } from "solid-js";
import { matches, NO_FILTER, type Filter } from "../data/filter";
import { liveIssues } from "../data/rules";
import { sortTasks, type Sort } from "../data/sort";
import { FilterBar } from "./FilterBar";
import { GateKey } from "./Gates";
import { anyGate } from "./WorkspaceGates";
import { ProjBadge } from "./bits";
import { TaskRow } from "./ProjectView";
import { db, issues, openProject, projects } from "./store";

/** The filter of each project, kept while the app is open, so its list and board agree. */
const [byProject, setByProject] = createSignal<Record<string, Filter>>({});
export const projectFilter = (id: string) => byProject()[id] ?? NO_FILTER;
export const setProjectFilter = (id: string, f: Filter) => setByProject((all) => ({ ...all, [id]: f }));

/** The order of each project's list and board, kept as long as its filter is. */
const [sortByProject, setSortByProject] = createSignal<Record<string, Sort>>({});
export const projectSort = (id: string): Sort => sortByProject()[id] ?? "";
export const setProjectSort = (id: string, s: Sort) => setSortByProject((all) => ({ ...all, [id]: s }));

/** Tasks from every project, starting with what is being worked on. */
const START: Filter = { ...NO_FILTER, status: "doing" };
const [everywhere, setEverywhere] = createSignal<Filter>(START);
const [everywhereSort, setEverywhereSort] = createSignal<Sort>("");

/** Tasks across all projects not on the shelf, by project. */
export function AllTasks() {
  const all = createMemo(() => liveIssues(issues(), projects()));
  const shown = createMemo(() => {
    const f = everywhere();
    const hit = all().filter((i) => matches(i, f, db));
    // Closed work has no order of its own: latest first.
    return sortTasks(hit, everywhereSort() || (f.status === "done" || f.status === "dropped" ? "updated" : ""));
  });
  const groups = createMemo(() =>
    projects()
      .map((p) => ({ id: p.id, items: shown().filter((i) => i.projectId === p.id) }))
      .filter((g) => g.items.length),
  );
  return (
    <div class="work">
      <div class="workbar">
        <FilterBar items={all()} names={db} filter={everywhere()} onChange={setEverywhere} sort={everywhereSort()} onSort={setEverywhereSort} />
        <span class="spacer" />
        <span class="muted small">
          {shown().length} {shown().length === 1 ? "task" : "tasks"}
        </span>
      </div>
      <For each={groups()} keyed={(g) => g.id}>
        {(g) => (
          <section class="trackgroup">
            <header>
              <Show when={db.projects[g().id]}>
                {(p) => (
                  <button class="link projlink" onClick={() => openProject(p().id, "work")}>
                    <ProjBadge project={p()} size="xs" title="" /> <b>{p().name}</b>
                  </button>
                )}
              </Show>
              <span class="muted small">{g().items.length}</span>
            </header>
            <ul class="rows">
              <For each={g().items}>{(i) => <TaskRow issue={i} sort={everywhereSort()} />}</For>
            </ul>
          </section>
        )}
      </For>
      <Show when={anyGate(shown())}>
        <GateKey />
      </Show>
      <Show when={!groups().length}>
        <p class="muted">No task matches.</p>
      </Show>
    </div>
  );
}
