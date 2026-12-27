import type { SharedChange } from "./shared";
import type { SharedProject, SharedTask } from "./types";

/** Resolve only within the share. Older and transferred tasks can lack a creation event. */
export function readerFields(data: SharedProject, task: SharedTask, history: SharedChange[] | "failed" | null) {
  const milestone = data.milestones.find((m) => m.id === task.milestoneId);
  return {
    project: data.project.name,
    track: data.tracks.find((k) => k.id === task.trackId)?.name ?? "No track",
    milestone: milestone?.name ?? "No milestone",
    due: milestone?.due,
    state: milestone?.state,
    created: Array.isArray(history) ? history.find((change) => change.action === "created")?.at : undefined,
    updated: task.updatedAt,
  };
}
