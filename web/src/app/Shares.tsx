import { createSignal, For, Show } from "solid-js";
import type { Project, ShareLink } from "../data/types";
import { CopyBlock, relDay } from "./bits";
import { reread } from "./reread";
import { repo, toast, today } from "./store";

const ENDS = [
  [7, "for 7 days"],
  [30, "for 30 days"],
  [90, "for 90 days"],
  [0, "until I remove it"],
] as const;

/** After the #, which browsers send to nobody: not in a server's log, nor to a site the page links to. */
const address = (token: string) => `${location.origin}/shared#${token}`;

/** Links that let anyone read this project, on its Project tab. */
export function Shares(props: { project: Project }) {
  return (
    <section class="box">
      <h2>Share</h2>
      <p class="muted small">
        Anyone with the link can read this project without an account, and can't change anything. They see its tasks with
        descriptions, checks, evidence, links and public field history. They don't see the brief, rules, notes, work log, places, artifacts, sessions,
        what a Needs you step asks, or security alerts.
      </p>
      <Show when={repo.shares} fallback={<p class="muted small">Share links need the online version.</p>}>
        {/* Another project starts over, so a new link never shows under the wrong one. */}
        <For each={[props.project.id]}>{(id) => <Links project={id} />}</For>
      </Show>
    </section>
  );
}

function Links(props: { project: string }) {
  const api = repo.shares!;
  const project = props.project;
  const [list, setList] = createSignal<ShareLink[]>([]);
  const [name, setName] = createSignal("");
  const [days, setDays] = createSignal(30);
  const [fresh, setFresh] = createSignal<ShareLink | null>(null);
  const [busy, setBusy] = createSignal(false);
  const failed = (what: string) => (e: unknown) => toast(`Couldn't ${what}: ${e instanceof Error ? e.message : e}`, undefined, true);
  reread(() => api.list(project), setList, { fail: failed("load the share links") });
  const create = async () => {
    if (!name().trim() || busy()) return;
    setBusy(true);
    await api.create(project, { name: name().trim(), days: days() || undefined }).then((l) => {
      setFresh(l);
      setList([l, ...list().filter((x) => x.id !== l.id)]);
      setName("");
    }, failed("create the link"));
    setBusy(false);
  };
  const remove = (l: ShareLink) =>
    api.remove(l.id).then(() => {
      setList(list().filter((x) => x.id !== l.id));
      if (fresh()?.id === l.id) setFresh(null);
    }, failed("remove the link"));
  const ended = (l: ShareLink) => !!l.expiresAt && Date.parse(l.expiresAt) <= Date.now();
  return (
    <>
      <form class="inlineform" onSubmit={(e) => (e.preventDefault(), void create())}>
        <input aria-label="Who the link is for" placeholder="Who it's for" maxlength={100} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
        <select aria-label="How long the link works" value={days()} onChange={(e) => setDays(Number(e.currentTarget.value))}>
          <For each={ENDS}>{([d, label]) => <option value={d}>{label}</option>}</For>
        </select>
        <button type="submit" class="ghost" disabled={busy() || !name().trim()}>
          Create link
        </button>
      </form>
      <Show when={fresh()}>
        {(l) => (
          <div class="fresh">
            <p class="small">
              <b>Copy it now:</b> this is the only time the link for {l().name} is shown.
            </p>
            <CopyBlock text={address(l().token ?? "")} label="Copy link" class="secret" />
          </div>
        )}
      </Show>
      <ul class="plain">
        <For each={list()} keyed={(l) => l.id}>
          {(l) => (
            <li>
              <b class="ellipsis" title={l().name}>
                {l().name}
              </b>
              <span class="muted small">
                created {relDay(l().createdAt, today())} · {!l().expiresAt ? "no end date" : ended(l()) ? "ended" : `ends ${relDay(l().expiresAt!, today())}`}
              </span>
              <span class="spacer" />
              <button class="link" aria-label={`Remove the link for ${l().name}`} onClick={() => remove(l())}>
                Remove
              </button>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
