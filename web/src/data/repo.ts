import type {
  Artifact,
  Attachment,
  Build,
  ChangePage,
  ChangeQuery,
  Comment,
  CostPage,
  DayPlan,
  ExportPage,
  ExportPart,
  GitHubConnection,
  HistoryPage,
  Issue,
  IssueDetail,
  IssuePatch,
  Milestone,
  NewBuild,
  NewIssue,
  NewProject,
  Place,
  PlanItem,
  ProfilePatch,
  Project,
  ProjectPatch,
  Ref,
  Session,
  ShareLink,
  Snapshot,
  Token,
  Track,
  User,
} from "./types";

export type NewTrack = Pick<Track, "projectId" | "name"> & Partial<Pick<Track, "description" | "order">>;
export type TrackPatch = Partial<Pick<Track, "name" | "description" | "state" | "supersededBy" | "order">>;
export type NewMilestone = Pick<Milestone, "projectId" | "name"> & Partial<Pick<Milestone, "due">>;
export type MilestonePatch = Partial<Pick<Milestone, "name" | "description" | "due" | "state">>;
export type NewPlace = Pick<Place, "projectId" | "kind" | "location"> & Partial<Pick<Place, "description" | "paths">>;
export type PlacePatch = Partial<Pick<Place, "kind" | "location" | "description" | "paths">>;
export type NewArtifact = Pick<Artifact, "projectId" | "name" | "location"> &
  Partial<Pick<Artifact, "kind" | "description" | "status" | "issueId" | "placeId" | "milestoneId" | "expiresAt">>;
export type ArtifactPatch = Partial<Omit<NewArtifact, "projectId">>;
export type NewRef = Pick<Ref, "url"> & Partial<Pick<Ref, "kind" | "title" | "sessionId">>;

/** Notifications on your devices (see data/push.ts). */
export interface PushApi {
  /** The server's key; null if it isn't set up for notifications. */
  key(): Promise<{ key: string | null }>;
  add(device: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void>;
  remove(endpoint: string): Promise<void>;
  /** Send a sample to every device you turned them on for. */
  test(): Promise<{ sent: number }>;
}

/** Files on tasks. The bytes go straight to and from storage, at addresses that work for 15 minutes. */
export interface FilesApi {
  /** Make room for a file, refused past the plan's limits. It shows once a note or a check uses it. */
  create(issueId: string, file: { name: string; type: string; size: number }): Promise<{ file: Attachment; upload: { url: string; headers: Record<string, string> } }>;
  /** The file, with a signed address to read it at for the next minutes. */
  url(id: string): Promise<Attachment & { url: string }>;
  /** Off its note (null), or back on it. */
  move(id: string, commentId: string | null): Promise<Attachment>;
}

/** Pull request status from GitHub (read-only). */
export interface GitHubApi {
  status(): Promise<{ available: boolean; connection: GitHubConnection | null }>;
  /** The form that registers the app, to post to `url`. For an organization, name it and yourself. */
  connect(who: { org?: string; login?: string }): Promise<{ url: string; manifest: object }>;
  /** Back from GitHub with the app made. `install` is where to choose its repositories. */
  registered(code: string, state: string): Promise<{ install: string }>;
  /** Read GitHub if it is due: `news` only if it said something, `now` in any case. */
  refresh(when?: "news" | "now"): Promise<{ changed: boolean }>;
  disconnect(): Promise<void>;
}

/**
 * The only data boundary the UI knows about: IndexedDB offline, the Stephen
 * REST API online. Both enforce the same rules (Done-when gate, stage notes).
 */
export interface Repository {
  load(): Promise<Snapshot>;

  createProject(input: NewProject): Promise<Project>;
  updateProject(id: string, patch: ProjectPatch): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  /** Move everything in `src` into `dst`, then delete `src`. */
  mergeProject(src: string, dst: string): Promise<Project>;
  sessions(projectId: string): Promise<Session[]>;

  createTrack(input: NewTrack): Promise<Track>;
  updateTrack(id: string, patch: TrackPatch): Promise<Track>;
  createMilestone(input: NewMilestone): Promise<Milestone>;
  updateMilestone(id: string, patch: MilestonePatch): Promise<Milestone>;
  createPlace(input: NewPlace): Promise<Place>;
  updatePlace(id: string, patch: PlacePatch): Promise<Place>;
  deletePlace(id: string): Promise<void>;
  createArtifact(input: NewArtifact): Promise<Artifact>;
  updateArtifact(id: string, patch: ArtifactPatch): Promise<Artifact>;
  deleteArtifact(id: string): Promise<void>;

  createIssue(input: NewIssue): Promise<Issue>;
  updateIssue(id: string, patch: IssuePatch): Promise<Issue>;
  deleteIssue(id: string): Promise<void>;
  /** Bring a deleted issue back (undo), with its notes, log, links, blocks and place on Today. */
  restoreIssue(issue: Issue): Promise<Issue>;
  /** The issue with notes, work log, refs, artifacts and blocks. */
  issueDetail(id: string): Promise<IssueDetail>;
  /** `files` are ids from `files.create`. */
  addComment(issueId: string, body: string, files?: string[]): Promise<Comment>;
  addRef(issueId: string, ref: NewRef): Promise<Ref>;
  removeRef(issueId: string, refId: string): Promise<void>;
  /** `from` blocks `to` (on) or no longer does (off). */
  setBlock(from: string, to: string, on: boolean): Promise<void>;
  /** Make a task wait for a GitHub Actions workflow (only where `github` isn't null). */
  addBuild(issueId: string, build: NewBuild): Promise<Build>;
  removeBuild(issueId: string, buildId: string): Promise<void>;

  /** Today's plan (carrying over yesterday's unfinished items). */
  today(): Promise<DayPlan>;
  setToday(items: Pick<PlanItem, "issueId" | "slot">[]): Promise<DayPlan>;

  updateProfile(patch: ProfilePatch): Promise<User>;
  /** Files on tasks; null offline, where there is nowhere to keep them. */
  files: FilesApi | null;
  /** Null offline, where there is no account. */
  account: {
    /** Delete it and everything it has. `confirm`: its email address, as typed. */
    delete(confirm: string): Promise<void>;
  } | null;
  /** Personal access tokens for MCP clients; null offline. */
  tokens: {
    list(): Promise<Token[]>;
    create(name: string, scope: Token["scope"]): Promise<Token>;
    revoke(id: string): Promise<void>;
  } | null;
  /** Links that let anyone read a project; null offline. Without `days` a link works until it is removed. */
  shares: {
    list(projectId: string): Promise<ShareLink[]>;
    create(projectId: string, link: { name: string; days?: number }): Promise<ShareLink>;
    remove(id: string): Promise<void>;
  } | null;
  /** Null offline: there is no server to send them. */
  push: PushApi | null;
  github: GitHubApi | null;
  /** What changed and who did it, newest first; null offline, where nothing records it. */
  history: {
    list(q: ChangeQuery): Promise<ChangePage>;
    /** The same by session. `looked` is the moment to count from, when a visit has one already. `agents`: only their sessions, without the counts. */
    sessions(q: ChangeQuery & { looked?: string; agents?: boolean }): Promise<HistoryPage>;
    /** Remember that the person has History open, or just left it. */
    seen(): Promise<void>;
    /** What the sessions of the last weeks cost. */
    costs(): Promise<CostPage>;
  } | null;
  /** A page of one part of an export (see data/export.ts). */
  exportPart(part: ExportPart, project?: string, after?: string): Promise<ExportPage>;
  /** Add the demo projects (refused unless there are no projects). */
  addDemo(): Promise<void>;
  /** Delete the demo projects with everything in them; the rest stays. */
  removeDemo(): Promise<void>;
  /** Drop all data and reseed (demo only). */
  reset(): Promise<void>;
}

/** Wrap a repository with artificial latency, to judge optimistic UI. */
export function withLatency(repo: Repository, ms: number): Repository {
  if (!ms) return repo;
  const slow = <F extends (...a: never[]) => Promise<unknown>>(f: F) =>
    ((...a: Parameters<F>) => new Promise((res, rej) => setTimeout(() => f(...a).then(res, rej), ms))) as F;
  const out = { ...repo } as Record<string, unknown>;
  for (const [k, v] of Object.entries(repo))
    if (typeof v === "function" && k !== "load" && k !== "reset") out[k] = slow(v.bind(repo));
  return out as unknown as Repository;
}
