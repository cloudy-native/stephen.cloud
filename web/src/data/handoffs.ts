import type { Handoff } from "./types";

/** A preference, never a hard gate. */
const labels = { after: "Follows", next: "Fast follow", sharedPr: "Shares PR with" };

export function handoffLabel(h: Pick<Handoff, "kind" | "key">) {
  return `${labels[h.kind]} ${h.key}`;
}
