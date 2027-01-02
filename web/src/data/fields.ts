/** A task's own dates and numbers, by name. */
export type FieldValue = number | string;
export type Fields = Record<string, FieldValue>;
/** null takes a field out; those left out stay. */
export type FieldsPatch = Record<string, FieldValue | null>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** As merge_fields on the server: a name matches in any case, and is then spelled as in the patch. */
export function mergeFields(cur: Fields = {}, patch: FieldsPatch = {}): Fields {
  const out = { ...cur };
  // Removals first, so that an undo can take out one spelling and put back another.
  for (const [name, v] of Object.entries(patch).sort((a, b) => Number(a[1] !== null) - Number(b[1] !== null))) {
    for (const k of Object.keys(out)) if (same(k, name)) delete out[k];
    if (v !== null) out[name.trim()] = v;
  }
  return out;
}

/** The patch that turns `next` back into `prev`, leaving fields that are the same alone. */
export function undoFields(prev: Fields = {}, next: Fields = {}): FieldsPatch {
  const gone = Object.keys(next).filter((k) => !(k in prev)).map((k) => [k, null] as const);
  const was = Object.entries(prev).filter(([k, v]) => next[k] !== v);
  return Object.fromEntries([...gone, ...was]);
}

/** A task's value for a name, in any case. Undefined without one. */
export const fieldOf = (t: { fields?: Fields }, name: string): FieldValue | undefined => Object.entries(t.fields ?? {}).find(([k]) => same(k, name))?.[1];

export interface FieldName {
  name: string;
  type: "number" | "date";
}

/** The fields these tasks have, each name once whatever its case, in order. The tasks' order makes no difference: a sort menu depends on it. */
export function fieldNames(tasks: readonly { fields?: Fields }[]): FieldName[] {
  const found = new Map<string, FieldName>();
  for (const t of tasks)
    for (const [name, v] of Object.entries(t.fields ?? {})) {
      const key = name.toLowerCase();
      const had = found.get(key);
      found.set(key, { name: had && had.name < name ? had.name : name, type: typeof v === "number" || had?.type === "number" ? "number" : "date" });
    }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** As people read it: 1,234.5 or 20 Dec 2026. */
export const fieldText = (v: FieldValue): string =>
  typeof v === "number"
    ? v.toLocaleString(undefined, { maximumFractionDigits: 10 })
    : new Date(`${v}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
