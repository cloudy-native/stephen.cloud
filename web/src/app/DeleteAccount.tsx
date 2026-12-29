import { createSignal, Show } from "solid-js";
import { signedOutByDeletion } from "../auth/deleted";
import { PRIVACY_URL } from "../links";
import { ExportButtons } from "./Export";
import { repo } from "./store";

/** At the end of Settings: delete the account with all it holds, after its email address is typed. Not offline, where there is no account. */
export function DeleteAccount() {
  const api = repo.account;
  const [open, setOpen] = createSignal(false);
  const [email, setEmail] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    try {
      await api!.delete(email().trim());
      await signedOutByDeletion();
    } catch (err) {
      setError(`Couldn't delete the account: ${err instanceof Error ? err.message : err}`);
      setBusy(false);
    }
  };

  return (
    <Show when={api}>
      <section id="delete-account">
        <h2>Delete account</h2>
        <p class="muted">
          Deletes your sign-in and your whole workspace: every project, task, note, file and history entry. Your agents and
          share links stop working at once.{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noopener">
            What backups keep, and for how long
          </a>
        </p>
        <Show
          when={open()}
          fallback={
            <button class="ghost dangerbtn" onClick={() => setOpen(true)}>
              Delete account…
            </button>
          }
        >
          <form class="box danger deleteaccount" onSubmit={submit}>
            <p>
              <b>This can't be undone.</b> To keep a copy, export it first:
            </p>
            <ExportButtons />
            <label class="field block">
              <span>Type your account's email address</span>
              <input
                type="email"
                autocomplete="off"
                required
                ref={(el) => queueMicrotask(() => el.focus())}
                value={email()}
                onInput={(e) => setEmail(e.currentTarget.value)}
              />
            </label>
            <Show when={error()}>
              <p class="err" role="alert">
                {error()}
              </p>
            </Show>
            <div class="inlineform">
              <button type="submit" class="ghost dangerbtn" disabled={busy() || !email().includes("@")}>
                {busy() ? "Deleting…" : "Delete my account and data"}
              </button>
              <button type="button" class="ghost" disabled={busy()} onClick={() => (setOpen(false), setEmail(""), setError(undefined))}>
                Cancel
              </button>
            </div>
          </form>
        </Show>
      </section>
    </Show>
  );
}
