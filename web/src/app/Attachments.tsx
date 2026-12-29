import { createEffect, createSignal, For, Show } from "solid-js";
import { fileHref, filesIn, fileSize, fileUrls, isPicture, sendFile } from "../data/files";
import type { Attachment } from "../data/types";
import { Icon } from "./bits";
import { repo, toast } from "./store";

/** Files on a task (docs/design/attachments.md): shown on notes and checks, and added by picking, pasting or dropping. */

let urls: ReturnType<typeof fileUrls> | undefined;
const urlOf = (id: string, again = false) => (urls ??= fileUrls(repo.files!))(id, again);

/** Send files to a task; those that fail say why and are left out. */
export async function send(issueId: string, files: File[]): Promise<Attachment[]> {
  const sent = await Promise.all(
    files.map((f) =>
      sendFile(repo.files!, issueId, f).catch((e: unknown) => void toast(`Couldn't attach ${f.name}: ${e instanceof Error ? e.message : e}`, undefined, true)),
    ),
  );
  return sent.filter((f) => !!f);
}

/** For a paste or a drop on `el`: hands over its files, and leaves text to the browser. */
export const takesFiles = (onFiles: (files: File[]) => void) => {
  const take = (e: Event, data: DataTransfer | null) => {
    const files = repo.files ? filesIn(data) : [];
    if (!files.length) return;
    e.preventDefault();
    onFiles(files);
  };
  return {
    onPaste: (e: ClipboardEvent) => take(e, e.clipboardData),
    onDrop: (e: DragEvent) => take(e, e.dataTransfer),
    // Without this the browser would open a dropped file instead of the app.
    onDragOver: (e: DragEvent) => repo.files && e.dataTransfer?.types.includes("Files") && e.preventDefault(),
  };
};

/** A paperclip that picks files. */
export function AttachButton(props: { label: string; busy?: boolean; /** Left out of Tab's way, as in a list of fields. */ aside?: boolean; onFiles: (files: File[]) => void }) {
  let input!: HTMLInputElement;
  return (
    <Show when={repo.files}>
      <button type="button" class="ghost iconbtn clip" tabindex={props.aside ? "-1" : undefined} title={props.label} aria-label={props.label} disabled={props.busy} onClick={() => input.click()}>
        <Icon name="clip" size={16} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          // Picking the same file again must count as a change.
          e.currentTarget.value = "";
          if (files.length) props.onFiles(files);
        }}
      />
    </Show>
  );
}

/** Files as small pictures, or by name. */
export function FileList(props: { files: Attachment[]; onRemove?: (f: Attachment) => void }) {
  return (
    <Show when={props.files.length}>
      <ul class="files">
        <For each={props.files} keyed={(f) => f.id}>
          {(f) => (
            <li>
              <FileLink file={f()} />
              <Show when={props.onRemove}>
                {(remove) => (
                  <button class="link muted" aria-label={`Remove ${f().name}`} title="Remove file" onClick={() => remove()(f())}>
                    ×
                  </button>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function FileLink(props: { file: Attachment }) {
  const [src, setSrc] = createSignal<string | null>(null);
  const [gone, setGone] = createSignal(false);
  let retried = false;
  createEffect(
    () => (isPicture(props.file) ? props.file.id : null),
    (id) => void (id && urlOf(id).then(setSrc, () => setGone(true))),
  );
  const download = async () => {
    try {
      // Storage says to save it, so the app stays.
      window.location.assign(await urlOf(props.file.id));
    } catch (e) {
      toast(`Couldn't open ${props.file.name}: ${e instanceof Error ? e.message : e}`, undefined, true);
    }
  };
  return (
    <a
      class={{ file: true, picture: !!src() && !gone() }}
      href={fileHref(props.file)}
      target="_blank"
      rel="noopener"
      title={`${props.file.name}, ${fileSize(props.file.size)}`}
      onClick={(e) => {
        // A picture opens on its page, as does anything with ⌘ or Ctrl held. A plain press on another file saves it.
        if (isPicture(props.file) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void download();
      }}
    >
      <Show
        when={!gone() && src()}
        fallback={
          <>
            <Icon name="notes" size={14} />
            <span class="ellipsis">{props.file.name}</span>
            <span class="muted small">{fileSize(props.file.size)}</span>
          </>
        }
      >
        {(url) => (
          <img
            src={url()}
            alt={props.file.name}
            onError={() => {
              // Its address may have run out while the task stayed open.
              if (retried) return setGone(true);
              retried = true;
              urlOf(props.file.id, true).then(setSrc, () => setGone(true));
            }}
          />
        )}
      </Show>
    </a>
  );
}

interface Draft {
  key: string;
  name: string;
  /** Undefined while it is on its way. */
  file?: Attachment;
}

/** Files waiting for a note to be saved, for one task at a time. */
export function createDrafts(issueId: () => string) {
  const [drafts, setDrafts] = createSignal<Draft[]>([]);
  // Another task: what isn't on a note by then is forgotten here, and by the server after a day.
  createEffect(issueId, () => void setDrafts([]));
  return {
    list: drafts,
    sending: () => drafts().some((d) => !d.file),
    files: () => drafts().flatMap((d) => (d.file ? [d.file] : [])),
    clear: () => void setDrafts([]),
    remove: (key: string) => void setDrafts((l) => l.filter((d) => d.key !== key)),
    add(files: File[]) {
      for (const f of files) {
        const key = crypto.randomUUID();
        setDrafts((l) => [...l, { key, name: f.name }]);
        void send(issueId(), [f]).then(([file]) => setDrafts((l) => (file ? l.map((d) => (d.key === key ? { ...d, file } : d)) : l.filter((d) => d.key !== key))));
      }
    },
  };
}

export function DraftList(props: { drafts: ReturnType<typeof createDrafts> }) {
  return (
    <Show when={props.drafts.list().length}>
      <ul class="files">
        <For each={props.drafts.list()} keyed={(d) => d.key}>
          {(d) => (
            <li>
              <Show
                when={d().file}
                fallback={
                  <span class="file muted" role="status">
                    <span class="ellipsis">{d().name}</span> <span class="small">sending…</span>
                  </span>
                }
              >
                {(f) => <FileLink file={f()} />}
              </Show>
              <button class="link muted" aria-label={`Leave out ${d().name}`} title="Leave out" onClick={() => props.drafts.remove(d().key)}>
                ×
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
