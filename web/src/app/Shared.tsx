import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { SITE_URL } from "../../../site";
import { sharedGroups, watchShared } from "../data/shared";
import type { SharedProject, SharedTask } from "../data/types";
import { STATUS_LABEL } from "../data/types";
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
  const p = () => props.data.project;
  const groups = createMemo(() => sharedGroups(props.data));
  const milestones = () => props.data.milestones.filter((m) => m.state === "open");
  return (
    <>
      <header>
        <ProjBadge project={p()} size="lg" />
        <h1>{p().name}</h1>
        <StagePill stage={p().stage} />
        <span class="spacer" />
        <span class="muted small">Read only</span>
      </header>
      <Show when={milestones().length}>
        <p class="muted small">
          Next: {milestones().map((m) => (m.due ? `${m.name} (${m.due})` : m.name)).join(" · ")}
        </p>
      </Show>
      <For each={groups()} keyed={(g) => g.id} fallback={<p class="muted">No tasks yet.</p>}>
        {(g) => (
          <details class="box" open={!g().folded}>
            <summary>
              <h2>{g().name}</h2> <span class="count">{g().tasks.length}</span>
            </summary>
            <ul class="sharedlist">
              <For each={g().tasks} keyed={(t) => t.id}>
                {(t) => <Task task={t()} milestone={props.data.milestones.find((m) => m.id === t().milestoneId)?.name} />}
              </For>
            </ul>
          </details>
        )}
      </For>
    </>
  );
}

function Task(props: { task: SharedTask; milestone?: string }) {
  const t = () => props.task;
  return (
    <li>
      <details>
        <summary>
          <TypeIcon type={t().type} />
          <span class="key">{t().key}</span>
          <span class="summary" title={t().summary}>
            {t().summary}
          </span>
          {/* "Needs you" is said to the owner; to anyone else the task is waiting. */}
          <span class={`lozenge st-${t().status}`}>{t().status === "needs_you" ? "Waiting" : STATUS_LABEL[t().status]}</span>
        </summary>
        <div class="sharedtask">
          <p class="muted small">
            {[
              `${t().priority[0]!.toUpperCase()}${t().priority.slice(1)} priority`,
              props.milestone,
              t().blockedBy.length ? `Blocked by ${t().blockedBy.join(", ")}` : "",
              ...t().labels,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Show when={t().description}>
            <Markdown text={t().description} />
          </Show>
          <Show when={t().doneWhen.length}>
            <h3>Done when</h3>
            <ul>
              <For each={t().doneWhen} keyed={false}>
                {(c) => (
                  <li>
                    {c().evidence ? "✓" : "○"} {c().text}
                    <Show when={c().evidence}>{(e) => <Markdown class="muted small" text={e()} />}</Show>
                  </li>
                )}
              </For>
            </ul>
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
        </div>
      </details>
    </li>
  );
}
