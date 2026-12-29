import { Show } from "solid-js";

export function BuildNotice(props: { build: string | null; pending?: boolean; dismiss: () => void }) {
  return (
    <Show when={props.build}>
      <div class="toast">
        <span>A new version of Stephen is ready.</span>
        <button class="link" disabled={props.pending} onClick={() => location.reload()}>
          Reload
        </button>
        <button class="link muted" aria-label="Dismiss" onClick={props.dismiss}>
          ×
        </button>
      </div>
    </Show>
  );
}
