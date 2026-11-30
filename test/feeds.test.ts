import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { walkFeed, FEEDS } from "../src/feeds.js";

const entry = (id: string, updated: string) =>
  `<entry><id>${id}</id><updated>${updated}</updated><link href="https://x/${id}"/></entry>`;
const page = (next: string | null, ...entries: string[]) =>
  `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">` +
  (next ? `<link href="${next}" rel="next"/>` : "") +
  entries.join("") +
  `</feed>`;

const first = FEEDS.placsp;
const p2 = "https://example.test/feed_20261126_100000.atom";
const p3 = "https://example.test/feed_20261123_100000.atom";
const p4 = "https://example.test/feed_20261120_100000.atom";
const pages: Record<string, string> = {
  [first]: page(p2, entry("a", "2026-11-29T10:00:00.000+01:00"), entry("b", "2026-11-28T10:00:00.000+01:00")),
  [p2]: page(p3, entry("c", "2026-11-26T10:00:00.000+01:00"), entry("d", "2026-11-24T10:00:00.000+01:00")),
  [p3]: page(p4, entry("e", "2026-11-22T10:00:00.000+01:00")),
  [p4]: page(null, entry("f", "2026-11-19T10:00:00.000+01:00")),
};

function fakeFetch() {
  const calls: string[] = [];
  const fetchText = async (url: string) => {
    calls.push(url);
    const body = pages[url];
    if (!body) throw new Error(`unexpected url ${url}`);
    return body;
  };
  return { calls, fetchText };
}

test("walkFeed stops after the page older than stopBefore", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "feeds-"));
  const { calls, fetchText } = fakeFetch();
  const out = await walkFeed("placsp", "2026-11-23T00:00:00", { cacheDir, fetchText });
  assert.deepEqual(calls, [first, p2, p3]);
  assert.deepEqual(out.map((t) => t.id), ["a", "b", "c", "d", "e"]);
});

test("walkFeed uses cache for paginated pages", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "feeds-"));
  await walkFeed("placsp", "2026-11-23T00:00:00", { cacheDir, ...fakeFetch() });
  const second = fakeFetch();
  await walkFeed("placsp", "2026-11-23T00:00:00", { cacheDir, fetchText: second.fetchText });
  assert.deepEqual(second.calls, [first]);
});
