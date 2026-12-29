import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { errorText } from "../auth/ui";
import { apiCaller } from "../data/backend";
import { fileAt, fileHref, fileSize, isPicture } from "../data/files";
import type { Attachment } from "../data/types";
import { Logo } from "../Logo";
import "./filepage.css";

type Opened = Attachment & { url: string };

/**
 * A file at an address of its own, /files/<id>/<name> (docs/design/attachments.md). It never runs out and says nothing
 * secret: the signed one, which does, stays behind the page. Without the workspace, so it opens fast.
 */
export function FilePage() {
  const id = fileAt(location.pathname)!;
  const [file, setFile] = createSignal<Opened>();
  const [error, setError] = createSignal<string>();
  const [failed, setFailed] = createSignal<string>();
  const [waking, setWaking] = createSignal(false);
  const call = apiCaller(setWaking);
  const read = () => call<Opened>("GET", `/files/${id}`);

  onSettled(() => {
    read().then(
      (f) => {
        // Only the id counts; show the real name whatever the link said.
        window.history.replaceState(null, "", fileHref(f));
        document.title = `${f.name} · Stephen`;
        setFile(f);
      },
      (e: unknown) => setError((e as { status?: number }).status === 404 ? "It was removed, or it belongs to another account." : errorText(e)),
    );
  });

  let retried = false;
  /** Its signed address may have run out while the page stayed open. */
  const again = () => {
    if (retried) return setFailed("The picture didn't load. It may not have finished uploading.");
    retried = true;
    read().then(setFile, (e) => setFailed(errorText(e)));
  };
  // Storage says to save it, so this page stays.
  const download = () => {
    setFailed(undefined);
    read().then((f) => location.assign(f.url), (e) => setFailed(errorText(e)));
  };

  return (
    <main class="filepage">
      <Switch>
        <Match when={file()}>
          {(f) => (
            <>
              <header>
                <a href="/" aria-label="Stephen home">
                  <Logo size={22} />
                </a>
                <h1>{f().name}</h1>
                <span class="size">{fileSize(f().size)}</span>
                <a href={`/?task=${f().issueId}`}>Open its task</a>
              </header>
              <Show when={failed()}>
                <p role="alert">{failed()}</p>
              </Show>
              <Show when={isPicture(f())} fallback={<button onClick={download}>Download</button>}>
                <Show when={!failed()}>
                  <img src={f().url} alt={f().name} onError={again} />
                </Show>
              </Show>
            </>
          )}
        </Match>
        <Match when={error()}>
          <h1>This file can't be opened</h1>
          <p role="alert">{error()}</p>
          <a href="/">Go to Stephen</a>
        </Match>
        <Match when={true}>
          <p role="status">{waking() ? "Waking Stephen. This takes about 15 seconds…" : "Loading…"}</p>
        </Match>
      </Switch>
    </main>
  );
}
