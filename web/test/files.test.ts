import { describe, expect, it } from "bun:test";
import { fileAt, fileHref, filesIn, fileSize, fileUrls, sendFile } from "../src/data/files";
import type { FilesApi } from "../src/data/repo";
import type { Attachment } from "../src/data/types";

const saved: Attachment = { id: "f1", issueId: "i1", commentId: null, name: "a.png", type: "image/png", size: 3, createdAt: "2026-12-29T00:00:00Z" };

function api(over: Partial<FilesApi> = {}): FilesApi {
  return {
    create: async () => ({ file: saved, upload: { url: "https://files.example/x", headers: { "content-type": "image/png" } } }),
    url: async (id) => ({ ...saved, url: `https://files.example/${id}` }),
    move: async () => saved,
    ...over,
  };
}

describe("files", () => {
  it("sends the bytes to storage, not to the API", async () => {
    const calls: [string, RequestInit][] = [];
    const send = (async (url: string, init: RequestInit) => (calls.push([url, init]), new Response(null))) as unknown as typeof fetch;
    const f = new File(["abc"], "a.png", { type: "image/png" });
    expect(await sendFile(api(), "i1", f, send)).toEqual(saved);
    expect(calls).toEqual([["https://files.example/x", { method: "PUT", headers: { "content-type": "image/png" }, body: f }]]);
  });

  it("says when storage refuses", async () => {
    const send = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
    expect(sendFile(api(), "i1", new File(["abc"], "a.png"), send)).rejects.toThrow("refused (403)");
  });

  it("asks for an address once while it works, again after that, and again after a failure", async () => {
    let asked = 0;
    let at = 0;
    let fail = false;
    const urls = fileUrls(api({ url: async () => (asked++, fail ? Promise.reject(new Error("no")) : { ...saved, url: `u${asked}` }) }), () => at);
    expect([await urls("f1"), await urls("f1")]).toEqual(["u1", "u1"]);
    expect(await urls("f1", true)).toBe("u2");
    at = 14 * 60_000;
    expect(await urls("f1")).toBe("u3");
    fail = true;
    await urls("f2").catch(() => {});
    fail = false;
    expect(await urls("f2")).toBe("u5");
  });

  it("leaves pasted text alone, also when it brings a picture of itself", () => {
    const file = new File(["x"], "x.png");
    const data = (types: string[]) => ({ types, files: [file] }) as unknown as DataTransfer;
    expect(filesIn(data(["Files"]))).toEqual([file]);
    expect(filesIn(data(["text/plain", "Files"]))).toEqual([]);
    expect(filesIn(null)).toEqual([]);
  });

  it("gives a file an address that says its name and is found by its id", () => {
    const id = "0485a2f4-a60d-4fd0-b9f6-d7b4f77e48d4";
    const href = fileHref({ id, name: "Shot 1/2 50%?#.png" });
    expect(href).toBe(`/files/${id}/Shot%201%2F2%2050%25%3F%23.png`);
    expect([href, `/files/${id}`, `/files/${id}/renamed.png`].map(fileAt)).toEqual([id, id, id]);
    expect(["/", "/t/PIVO-1", "/files/", "/files/x/a.png", `/files/${id}0/a.png`, `/x/files/${id}`].map(fileAt)).toEqual([null, null, null, null, null, null]);
  });

  it("writes sizes as people read them", () => {
    expect([5, 2048, 1024 * 1024, 3.4 * 1024 * 1024].map(fileSize)).toEqual(["5 B", "2 KB", "1 MB", "3.4 MB"]);
  });
});
