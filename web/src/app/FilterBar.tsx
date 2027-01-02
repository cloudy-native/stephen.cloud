import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import { choices, isFiltering, NO_FILTER, NONE, type Filter, type Filterable, type Names } from "../data/filter";
import { fieldNames, type Fields } from "../data/fields";
import { sortField, sortOptions, type Sort } from "../data/sort";
import { PRIORITIES, STATUS_LABEL, STATUSES, type Status } from "../data/types";

/** The menus above a list or board of tasks, in the app and on a shared page. Nothing here may import the store: a shared page has none. */
export function FilterBar(props: {
  items: readonly (Filterable & { fields?: Fields })[];
  names: Names;
  filter: Filter;
  onChange: (f: Filter) => void;
  sort: Sort;
  onSort: (s: Sort) => void;
  /** The app's board has its statuses as columns, so it leaves that one out. */
  noStatus?: boolean;
  /** What to call a status, when not by its usual name. */
  statusName?: (s: Status) => string;
  /** The menu to group by, where there is one. */
  children?: JSX.Element;
}) {
  const f = () => props.filter;
  const set = (patch: Partial<Filter>) => props.onChange({ ...f(), ...patch });
  const opts = createMemo(() => choices(props.items, f(), props.names));
  const orders = createMemo(() => {
    const all = sortOptions(fieldNames(props.items));
    // The one chosen stays, even when its last field is gone.
    return props.sort && !all.some(([value]) => value === props.sort) ? [...all, [props.sort, sortField(props.sort)!] as const] : all;
  });
  const on = () => isFiltering(props.noStatus ? { ...f(), status: "" } : f());
  return (
    <div class="filters" role="group" aria-label="Filter and sort tasks">
      <Show when={!props.noStatus}>
        <select class={{ on: !!f().status }} aria-label="Status" value={f().status} onChange={(e) => set({ status: e.currentTarget.value as Filter["status"] })}>
          <option value="">Any status</option>
          <option value="open">Open</option>
          <For each={STATUSES}>{(s) => <option value={s}>{(props.statusName ?? ((x) => STATUS_LABEL[x]))(s)}</option>}</For>
        </select>
      </Show>
      <select class={{ on: !!f().type }} aria-label="Type" value={f().type} onChange={(e) => set({ type: e.currentTarget.value as Filter["type"] })}>
        <option value="">Any type</option>
        <option value="task">Task</option>
        <option value="bug">Bug</option>
      </select>
      <select class={{ on: !!f().priority }} aria-label="Priority" value={f().priority} onChange={(e) => set({ priority: e.currentTarget.value as Filter["priority"] })}>
        <option value="">Any priority</option>
        <For each={PRIORITIES}>{(p) => <option value={p}>{p[0]!.toUpperCase() + p.slice(1)}</option>}</For>
      </select>
      <NameSelect label="Track" names={opts().tracks} value={f().track} onChange={(track) => set({ track })} />
      <NameSelect label="Milestone" names={opts().milestones} value={f().milestone} onChange={(milestone) => set({ milestone })} />
      <NameSelect label="Label" names={opts().labels} value={f().label} onChange={(label) => set({ label })} />
      <select class={{ on: !!props.sort }} aria-label="Sort by" value={props.sort} onChange={(e) => props.onSort(e.currentTarget.value as Sort)}>
        {/* By value: options made anew would lose the one chosen. */}
        <For each={orders()} keyed={([value]) => value}>{(o) => <option value={o()[0]}>{o()[1]}</option>}</For>
      </select>
      {props.children}
      <Show when={on()}>
        <button class="link small" onClick={() => props.onChange(NO_FILTER)}>
          Clear filters
        </button>
      </Show>
    </div>
  );
}

/** One of the names in use, or none of them. Left out while nothing has one. */
function NameSelect(props: { label: string; names: string[]; value: string; onChange: (v: string) => void }) {
  const noun = () => props.label.toLowerCase();
  return (
    <Show when={props.names.length || props.value}>
      <select class={{ on: !!props.value }} aria-label={props.label} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>
        <option value="">Any {noun()}</option>
        <option value={NONE}>No {noun()}</option>
        <For each={props.names}>{(n) => <option value={n}>{n}</option>}</For>
      </select>
    </Show>
  );
}
