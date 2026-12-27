import { createMemo } from "solid-js";
import { nextGate } from "../data/gates";
import type { Issue } from "../data/types";
import { GateDiagram } from "./Gates";
import { db } from "./store";

export function GateMark(props: { issue: Issue }) {
  const gate = createMemo(() => nextGate(props.issue, db));
  return <GateDiagram gate={gate()} />;
}

/** Whether any of these tasks waits for something. */
export const anyGate = (items: Issue[]) => items.some((i) => nextGate(i, db));
