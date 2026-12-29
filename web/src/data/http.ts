import type { Repository } from "./repo";
import { refKind } from "./rules";
import type {
  Artifact,
  Attachment,
  Build,
  ChangePage,
  Comment,
  CostPage,
  DayPlan,
  ExportPage,
  HistoryPage,
  Issue,
  IssueDetail,
  Milestone,
  Place,
  Project,
  Ref,
  Session,
  ShareLink,
  Snapshot,
  Token,
  Track,
  User,
} from "./types";

export interface HttpOptions {
  /** Base URL; "" means same origin (CloudFront proxies /api/*). */
  base?: string;
  /** For the Authorization header: a Cognito ID token, or a share link's. */
  token: () => Promise<string>;
  /** Called with true while Aurora resumes from auto-pause, false after. */
  onWaking?: (waking: boolean) => void;
  /** The account was deleted, from another tab or device. */
  onGone?: () => void;
}

/** This tab, so it can tell its own changes from others' in live updates. */
export const TAB = crypto.randomUUID();

const RESUME_BUDGET_MS = 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "?a=1&b=2", leaving out what isn't set. */
const query = (q: object) => {
  const set = Object.entries(q).filter(([, v]) => v !== undefined && v !== "");
  return set.length ? `?${new URLSearchParams(set.map(([k, v]) => [k, String(v)]))}` : "";
};

export type ApiCall = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** Authenticated JSON calls to `/api<path>`, waiting out an Aurora resume. */
export function createApiCaller(opts: HttpOptions): ApiCall {
  const base = opts.base ?? "";

  return async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const started = Date.now();
    let waking = false;
    try {
      for (;;) {
        const res = await fetch(`${base}/api${path}`, {
          method,
          headers: {
            authorization: `Bearer ${await opts.token()}`,
            "x-pivot-tab": TAB,
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (res.status === 503 && Date.now() - started < RESUME_BUDGET_MS) {
          // Aurora is resuming (~15 s): say so and retry.
          if (!waking) opts.onWaking?.((waking = true));
          await sleep(Number(res.headers.get("retry-after") ?? 3) * 1000);
          continue;
        }
        if (res.status === 204) return undefined as T;
        const json = await res.json().catch(() => ({}));
        if (res.status === 410 && json.error === "account_deleted") opts.onGone?.();
        if (!res.ok) throw Object.assign(new Error(json.message ?? json.error ?? `HTTP ${res.status}`), { status: res.status });
        return json as T;
      }
    } finally {
      if (waking) opts.onWaking?.(false);
    }
  };
}

/** Repository over the Stephen REST API (services/api). */
export function createHttpRepository(opts: HttpOptions): Repository {
  const call = createApiCaller(opts);
  return {
    load: () => call<Snapshot>("GET", "/snapshot"),

    createProject: (input) => call<Project>("POST", "/projects", input),
    updateProject: (id, patch) => call<Project>("PATCH", `/projects/${id}`, patch),
    deleteProject: (id) => call<void>("DELETE", `/projects/${id}`),
    mergeProject: (src, dst) => call<Project>("POST", `/projects/${src}/merge`, { into: dst }),
    sessions: (id) => call<Session[]>("GET", `/projects/${id}/sessions`),

    createTrack: (t) => call<Track>("POST", "/tracks", t),
    updateTrack: (id, p) => call<Track>("PATCH", `/tracks/${id}`, p),
    createMilestone: (m) => call<Milestone>("POST", "/milestones", m),
    updateMilestone: (id, p) => call<Milestone>("PATCH", `/milestones/${id}`, p),
    createPlace: (x) => call<Place>("POST", "/places", x),
    updatePlace: (id, p) => call<Place>("PATCH", `/places/${id}`, p),
    deletePlace: (id) => call<void>("DELETE", `/places/${id}`),
    createArtifact: (a) => call<Artifact>("POST", "/artifacts", a),
    updateArtifact: (id, p) => call<Artifact>("PATCH", `/artifacts/${id}`, p),
    deleteArtifact: (id) => call<void>("DELETE", `/artifacts/${id}`),

    createIssue: (input) => call<Issue>("POST", "/issues", input),
    updateIssue: (id, patch) => call<Issue>("PATCH", `/issues/${id}`, patch),
    deleteIssue: (id) => call<void>("DELETE", `/issues/${id}`),
    restoreIssue: (issue) => call<Issue>("PUT", `/issues/${issue.id}`, issue),
    issueDetail: (id) => call<IssueDetail>("GET", `/issues/${id}/detail`),
    addComment: (issueId, body, files) => call<Comment>("POST", `/issues/${issueId}/comments`, { body, files }),
    addRef: (issueId, ref) => call<Ref>("POST", `/issues/${issueId}/refs`, { kind: refKind(ref.url), ...ref }),
    removeRef: (issueId, refId) => call<void>("DELETE", `/issues/${issueId}/refs/${refId}`),
    setBlock: (from, to, on) => call<void>(on ? "PUT" : "DELETE", `/issues/${from}/blocks/${to}`),
    addBuild: (issueId, build) => call<Build>("POST", `/issues/${issueId}/builds`, build),
    removeBuild: (issueId, id) => call<void>("DELETE", `/issues/${issueId}/builds/${id}`),

    today: () => call<DayPlan>("GET", "/today"),
    setToday: (items) => call<DayPlan>("PUT", "/today", { items }),

    updateProfile: (patch) => call<User>("PATCH", "/me", patch),
    files: {
      create: (issueId, file) => call("POST", `/issues/${issueId}/files`, file),
      url: (id) => call<Attachment & { url: string }>("GET", `/files/${id}`),
      move: (id, commentId) => call<Attachment>("PATCH", `/files/${id}`, { commentId }),
    },
    account: {
      delete: (confirm) => call<void>("DELETE", "/account", { confirm }),
    },
    tokens: {
      list: () => call<Token[]>("GET", "/tokens"),
      create: (name, scope) => call<Token>("POST", "/tokens", { name, scope }),
      revoke: (id) => call<void>("DELETE", `/tokens/${id}`),
    },
    shares: {
      list: (project) => call<ShareLink[]>("GET", `/projects/${project}/shares`),
      create: (project, link) => call<ShareLink>("POST", `/projects/${project}/shares`, link),
      remove: (id) => call<void>("DELETE", `/shares/${id}`),
    },
    push: {
      key: () => call<{ key: string | null }>("GET", "/push"),
      add: (device) => call<void>("POST", "/push", device),
      remove: (endpoint) => call<void>("DELETE", "/push", { endpoint }),
      test: () => call<{ sent: number }>("POST", "/push/test"),
    },
    github: {
      status: () => call("GET", "/github"),
      connect: (who) => call("POST", "/github/connect", who),
      registered: (code, state) => call("POST", "/github/registered", { code, state }),
      refresh: (when) => call("POST", "/github/refresh", { when }),
      disconnect: () => call<void>("DELETE", "/github"),
    },
    history: {
      list: (q) => call<ChangePage>("GET", `/changes${query(q)}`),
      sessions: (q) => call<HistoryPage>("GET", `/history${query(q)}`),
      seen: () => call<void>("POST", "/history/seen"),
      costs: () => call<CostPage>("GET", "/costs"),
    },
    exportPart: (part, project, after) => call<ExportPage>("GET", `/export${query({ part, project, after })}`),
    addDemo: () => call<void>("POST", "/demo"),
    removeDemo: () => call<void>("DELETE", "/demo"),
    reset: () => call<void>("POST", "/admin/reset"),
  };
}
