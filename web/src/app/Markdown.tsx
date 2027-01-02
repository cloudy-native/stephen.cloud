import { createSignal, flush, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { type Node, parseMarkdown } from "../data/markdown";

/** Built from elements and text alone, never from HTML. */
function dom(n: Node): globalThis.Node {
  if (typeof n === "string") return document.createTextNode(n);
  const e = document.createElement(n.tag);
  if (n.href) Object.assign(e, { href: n.href, target: "_blank", rel: "noopener noreferrer" });
  if (n.start !== undefined) (e as HTMLOListElement).start = n.start;
  e.append(...n.kids.map(dom));
  return e;
}

/** Text that people and agents write, with its Markdown shown. */
export function Markdown(props: { text: string; class?: string }) {
  return <div class={`md ${props.class ?? ""}`}>{parseMarkdown(props.text).map(dom) as never}</div>;
}

/** Markdown as it reads; press it, or Edit, to change its source. Empty, it is the field. */
export function MarkdownField(props: {
  /** Whose text it is, so that moving on to another one shows that one. */
  id: string;
  label: string;
  text: string;
  rows: number;
  placeholder?: string;
  maxlength?: number;
  class?: string;
  /** What goes above it, with the Edit button in it. Without one, Edit follows the text. */
  head?: (edit: JSX.Element) => JSX.Element;
  save: (text: string) => unknown;
}) {
  const [editing, setEditing] = createSignal<string | null>(null);
  let field: HTMLTextAreaElement | undefined;
  const open = () => editing() === props.id || !props.text.trim();
  const edit = () => {
    setEditing(props.id);
    flush();
    field?.focus();
  };
  const button = () => (
    <Show when={!open()}>
      <button type="button" class="link small" aria-label={`Edit ${props.label.toLowerCase()}`} onClick={edit}>
        Edit
      </button>
    </Show>
  );
  return (
    <>
      {props.head?.(button())}
      <Show
        when={open()}
        fallback={
          <div
            class={`mdview ${props.class ?? ""}`}
            onClick={(e) => {
              // Following a link or selecting text isn't asking to edit.
              if (!(e.target as HTMLElement).closest("a, button") && getSelection()?.isCollapsed !== false) edit();
            }}
          >
            <Markdown text={props.text} />
            {props.head ? null : button()}
          </div>
        }
      >
        <textarea
          ref={(el) => (field = el)}
          class={props.class}
          // Room for what is there, so a long text isn't edited through a slot.
          rows={Math.max(props.rows, Math.min(20, props.text.split("\n").length))}
          aria-label={props.label}
          value={props.text}
          placeholder={props.placeholder}
          maxlength={props.maxlength}
          onFocus={() => setEditing(props.id)}
          onBlur={(e) => {
            const v = e.currentTarget.value;
            setEditing(null);
            if (v !== props.text) props.save(v);
          }}
        />
      </Show>
    </>
  );
}
