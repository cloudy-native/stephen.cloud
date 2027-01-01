import type { SharedProject, SharedTask } from "./types";

/** Resolve only within the share. */
export function readerFields(data: SharedProject, task: SharedTask) {
  const milestone = data.milestones.find((m) => m.id === task.milestoneId);
  return {
    project: data.project.name,
    track: data.tracks.find((k) => k.id === task.trackId)?.name ?? "No track",
    milestone: milestone?.name ?? "No milestone",
    due: milestone?.due,
    state: milestone?.state,
    created: task.createdAt,
    updated: task.updatedAt,
  };
}
