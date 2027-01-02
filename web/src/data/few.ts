import type { Session } from "./types";

/** How many rows a long list shows before "more…". */
export const FEW = 10;

/** The first rows of a list, and the one just added wherever it sorts, so that it doesn't seem to vanish. */
export const few = <T extends { id: string }>(items: readonly T[], added = ""): T[] => items.filter((x, i) => i < FEW || x.id === added);

/** Sessions still at work, then the rest, each newest first. One that went quiet without wrapping up is not at work. */
export function bySession(sessions: readonly Session[]): { name: string; items: Session[] }[] {
  const active = (s: Session) => (s.state ? s.state === "running" : !s.endedAt);
  return [
    { name: "Active", items: sessions.filter(active) },
    { name: "Earlier", items: sessions.filter((s) => !active(s)) },
  ].filter((g) => g.items.length);
}
