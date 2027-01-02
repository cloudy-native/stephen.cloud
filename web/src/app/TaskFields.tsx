import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fieldNames, fieldOf, fieldText, type Fields, type FieldsPatch, type FieldValue } from "../data/fields";
import { sortField, type Sort } from "../data/sort";
import type { Issue } from "../data/types";
import { Icon } from "./bits";
import { undoTyping } from "./focus";
import { projectIssues, toast } from "./store";

/** What the list is sorted by, on a task that has it. */
export function SortedBy(props: { task: { fields?: Fields }; sort: Sort }) {
  const name = () => sortField(props.sort);
  const value = () => (name() ? fieldOf(props.task, name()!) : undefined);
  return (
    <Show when={value() !== undefined}>
      <span class="tasklabel" title={`${name()}: ${fieldText(value()!)}`}>
        {fieldText(value()!)}
      </span>
    </Show>
  );
}

/** What is typed in a date or number field: null when empty, undefined when it isn't a whole value yet. */
const typed = (el: HTMLInputElement): FieldValue | null | undefined => {
  if (!el.validity.valid) return undefined;
  return el.value === "" ? null : el.type === "number" ? el.valueAsNumber : el.value;
};

/** A task's own dates and numbers, as rows of its fields, and a + for another. Emptying one removes it. */
export function TaskFields(props: { issue: Issue; set: (patch: { fields: FieldsPatch }, label: string) => void }) {
  const [adding, setAdding] = createSignal(false);
  let plus: HTMLButtonElement | undefined;
  const done = () => {
    setAdding(false);
    queueMicrotask(() => plus?.focus({ preventScroll: true }));
  };
  const save = (name: string, v: FieldValue | null) => props.set({ fields: { [name]: v } }, `${props.issue.key} ${name} ${v === null ? "removed" : "changed"}`);
  return (
    <>
      <For each={Object.keys(props.issue.fields ?? {}).sort((a, b) => a.localeCompare(b))} keyed={(n) => n}>
        {(name) => {
          const value = () => props.issue.fields?.[name()];
          const text = () => String(value() ?? "");
          return (
            <label class="field">
              <span class="ellipsis" title={name()}>{name()}</span>
              {/* On leaving the field: a date being typed passes through years like 0002. */}
              <input
                type={typeof value() === "number" ? "number" : "date"}
                step="any"
                max={typeof value() === "number" ? undefined : "9999-12-31"}
                value={text()}
                onKeyDown={(e) => {
                  if (e.key === "Escape") undoTyping(e, text());
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const v = typed(e.currentTarget);
                  if (v === undefined) e.currentTarget.value = text();
                  else if (v !== value()) save(name(), v);
                }}
              />
            </label>
          );
        }}
      </For>
      <Show
        when={adding()}
        fallback={
          <button ref={plus} class="ghost small addfield" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} /> Date or number
          </button>
        }
      >
        <NewField issue={props.issue} onAdd={save} onClose={done} />
      </Show>
    </>
  );
}

function NewField(props: { issue: Issue; onAdd: (name: string, v: FieldValue) => void; onClose: () => void }) {
  const [name, setName] = createSignal("");
  const [picked, setPicked] = createSignal<"date" | "number">("date");
  const used = createMemo(() => fieldNames(projectIssues(props.issue.projectId)).filter((f) => fieldOf(props.issue, f.name) === undefined));
  /** A name the project uses already keeps its type. */
  const known = () => used().find((f) => f.name.toLowerCase() === name().trim().toLowerCase());
  const type = () => known()?.type ?? picked();
  let first!: HTMLInputElement;
  let input!: HTMLInputElement;
  onSettled(() => first.focus());
  const add = () => {
    const n = known()?.name ?? name().trim();
    const v = typed(input);
    if (!n) return first.focus();
    if (v === null || v === undefined) return input.focus();
    if (fieldOf(props.issue, n) !== undefined) return toast(`${props.issue.key} has ${n} already`, undefined, true);
    props.onAdd(n, v);
    props.onClose();
  };
  return (
    <form
      class="inlineform newfield"
      aria-label="Add a date or number"
      onSubmit={(e) => (e.preventDefault(), add())}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      }}
    >
      <input ref={first} list="fieldnames" maxlength={50} placeholder="Name, e.g. Uploaded" aria-label="Name" value={name()} onInput={(e) => setName(e.currentTarget.value)} />
      <datalist id="fieldnames">
        <For each={used()}>{(f) => <option value={f.name} />}</For>
      </datalist>
      <select aria-label="Type" value={type()} disabled={!!known()} onChange={(e) => setPicked(e.currentTarget.value as "date" | "number")}>
        <option value="date">Date</option>
        <option value="number">Number</option>
      </select>
      <input ref={input} type={type()} step="any" max={type() === "date" ? "9999-12-31" : undefined} aria-label="Value" />
      <button type="submit" class="ghost small">Add</button>
      <button type="button" class="ghost small" onClick={() => props.onClose()}>Cancel</button>
    </form>
  );
}
