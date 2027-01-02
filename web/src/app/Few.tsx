import { type Accessor, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { few } from "../data/few";

/** A long list: its first rows, and a button for the rest. */
export function Few<T extends { id: string }>(props: { items: T[]; class: string; /** Id of a row just added here, which always shows. */ added?: string; children: (item: Accessor<T>) => JSX.Element }) {
  const [all, setAll] = createSignal(false);
  const short = () => few(props.items, props.added);
  const hidden = () => props.items.length - short().length;
  return (
    <>
      <ul class={props.class}>
        <For each={all() ? props.items : short()} keyed={(x) => x.id}>
          {(x) => props.children(x)}
        </For>
      </ul>
      <Show when={hidden() > 0}>
        <button type="button" class="link small more" aria-expanded={all() ? "true" : "false"} onClick={() => setAll(!all())}>
          {all() ? "Show fewer" : `${hidden()} more…`}
        </button>
      </Show>
    </>
  );
}
