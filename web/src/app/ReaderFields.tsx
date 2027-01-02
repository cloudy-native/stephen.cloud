import { createMemo, For, Show } from "solid-js";
import { fieldText } from "../data/fields";
import { readerFields } from "../data/readerFields";
import type { SharedProject, SharedTask } from "../data/types";
import { PriorityIcon, TypeIcon } from "./bits";

export function ReaderFields(props: { data: SharedProject; task: SharedTask }) {
  const fields = createMemo(() => readerFields(props.data, props.task));
  const priority = () => props.task.priority;
  return (
    <dl class="fields readerFields">
      <div class="field"><dt>Project</dt><dd>{fields().project}</dd></div>
      <div class="field"><dt>Track</dt><dd>{fields().track}</dd></div>
      <div class="field">
        <dt>Milestone</dt>
        <dd>
          {fields().milestone}
          <Show when={fields().state && fields().state !== "open"}>
            <span class="muted small"> · {fields().state}</span>
          </Show>
          <Show when={fields().due}>
            {(due) => <span class="muted small"> · Due <time datetime={due()}>{due()}</time></span>}
          </Show>
        </dd>
      </div>
      <div class="field">
        <dt>Type</dt>
        <dd><TypeIcon type={props.task.type} /> {props.task.type === "bug" ? "Bug" : "Task"}</dd>
      </div>
      <div class="field">
        <dt>Priority</dt>
        <dd><PriorityIcon priority={priority()} /> {priority()[0]!.toUpperCase() + priority().slice(1)}</dd>
      </div>
      <div class="field">
        <dt>Labels</dt>
        <dd class="tasklabels">
          <For each={props.task.labels} fallback={<span class="muted">No labels</span>}>
            {(label) => <span class="tasklabel">{label}</span>}
          </For>
        </dd>
      </div>
      <For each={Object.entries(props.task.fields ?? {})}>
        {([name, value]) => <div class="field"><dt class="ellipsis" title={name}>{name}</dt><dd>{fieldText(value)}</dd></div>}
      </For>
      <Show when={fields().created}>
        {(at) => <div class="field"><dt>Created</dt><dd><time datetime={at()}>{new Date(at()).toLocaleString()}</time></dd></div>}
      </Show>
      <div class="field">
        <dt>Updated</dt>
        <dd><time datetime={fields().updated}>{new Date(fields().updated).toLocaleString()}</time></dd>
      </div>
    </dl>
  );
}
