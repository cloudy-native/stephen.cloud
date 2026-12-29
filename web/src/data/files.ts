import type { FilesApi } from "./repo";
import type { Attachment } from "./types";

/** Files on tasks: sending them to storage, and where to read them. */

/** What browsers show in place, and the server lets them (services/api/src/attachments.rs). Anything else downloads. */
export const isPicture = (f: Pick<Attachment, "type">) => /^image\/(png|jpeg|gif|webp|avif)$/.test(f.type);

/** A file's own address in the app, which never runs out. The name is there to be read; the id finds it. */
export const fileHref = (f: Pick<Attachment, "id" | "name">) => `/files/${f.id}/${encodeURIComponent(f.name)}`;

/** The id in such an address, or null for any other. */
export const fileAt = (path: string): string | null => /^\/files\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/|$)/i.exec(path)?.[1] ?? null;

/** "12 KB", "3.4 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1023.5 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}

/** Upload one file for a task. It shows once a note or a check uses it. */
export async function sendFile(api: FilesApi, issueId: string, f: File, send: typeof fetch = fetch): Promise<Attachment> {
  const { file, upload } = await api.create(issueId, { name: f.name || "file", type: f.type || "application/octet-stream", size: f.size });
  const res = await send(upload.url, { method: "PUT", headers: upload.headers, body: f });
  if (!res.ok) throw new Error(`the upload was refused (${res.status})`);
  return file;
}

/** Addresses work for 15 minutes; ask again a little before that. */
const FRESH_MS = 13 * 60_000;

/** Where to read files, asking the server once for each while its address works. */
export function fileUrls(api: FilesApi, now = Date.now) {
  const known = new Map<string, { until: number; url: Promise<string> }>();
  return (id: string, again = false): Promise<string> => {
    const have = known.get(id);
    if (have && !again && have.until > now()) return have.url;
    const url = api.url(id).then((r) => r.url);
    known.set(id, { until: now() + FRESH_MS, url });
    url.catch(() => known.delete(id));
    return url;
  };
}

/** Files in a paste or a drop. Text copied from a page or a document can carry a picture of itself: that is text. */
export function filesIn(data: DataTransfer | null): File[] {
  if (!data || data.types.includes("text/plain")) return [];
  return [...data.files];
}
