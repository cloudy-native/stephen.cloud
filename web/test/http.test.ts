import { afterEach, expect, test } from "bun:test";
import { createHttpRepository } from "../src/data/http";

const real = globalThis.fetch;
afterEach(() => void (globalThis.fetch = real));

const answer = (status: number, body?: unknown) => {
  const asked: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return asked;
};

test("deleting the account sends the typed address", async () => {
  const asked = answer(204);
  await createHttpRepository({ token: async () => "t" }).account!.delete("me@example.com");
  expect([asked[0].url, asked[0].init.method, asked[0].init.body]).toEqual(["/api/account", "DELETE", '{"confirm":"me@example.com"}']);
});

test("a tab whose account was deleted elsewhere is told, and other errors don't look like it", async () => {
  let gone = 0;
  const repo = createHttpRepository({ token: async () => "t", onGone: () => void gone++ });
  answer(404, { error: "not_found" });
  await expect(repo.load()).rejects.toThrow("not_found");
  expect(gone).toBe(0);
  answer(410, { error: "account_deleted", message: "this account was deleted" });
  await expect(repo.load()).rejects.toThrow("this account was deleted");
  expect(gone).toBe(1);
});
