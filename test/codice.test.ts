import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFeed, dedupeLatest } from "../src/codice.js";

const xml = readFileSync("test/fixtures/feed-sample.atom", "utf8");

test("parseFeed parses basic fields", () => {
  const { entries } = parseFeed(xml, "placsp");
  assert.equal(entries.length, 4);
  const t = entries[0]!;
  assert.equal(t.source, "placsp");
  assert.equal(t.fileNumber, "2026/ETSAE0287/00001366E");
  assert.ok(t.authority.length > 0);
  assert.ok(t.title.length > 0);
  assert.match(t.link, /^https:\/\/contrataciondelestado\.es\/wps\/poc\?uri=deeplink:detalle_licitacion/);
  assert.equal(typeof t.amountWithoutVat, "number");
  assert.equal(typeof t.amountWithVat, "number");
  assert.ok(t.cpvs.length > 0);
  const cn = t.notices.find((n) => n.type === "DOC_CN");
  assert.ok(cn);
  assert.match(cn.issueDate, /^\d{4}-\d{2}-\d{2}$/);
  const pcap = t.docs.filter((d) => d.kind === "PCAP");
  const ppt = t.docs.filter((d) => d.kind === "PPT");
  assert.equal(pcap.length, 1);
  assert.equal(ppt.length, 1);
  assert.match(pcap[0]!.url, /^https:\/\//);
  assert.ok(!pcap[0]!.url.includes("&amp;"));
  assert.ok(pcap[0]!.url.includes("&DocumentIdParam="));
  assert.match(t.deadlineDate ?? "", /^\d{4}-\d{2}-\d{2}$/);
});

test("parseFeed reads next link", () => {
  const page = parseFeed(xml, "placsp");
  assert.match(page.next ?? "", /Completo3_\d{8}_\d{6}\.atom$/);
  const min = page.entries.map((e) => e.updated).sort()[0];
  assert.equal(page.oldestUpdated, min);
});

test("parseFeed collects lot CPVs", () => {
  const t = parseFeed(xml, "placsp").entries[1]!;
  assert.ok(t.cpvs.includes("45211100"));
  assert.equal(new Set(t.cpvs).size, t.cpvs.length);
});

test("parseFeed keeps project-level amount, not lot amount", () => {
  const t = parseFeed(xml, "placsp").entries[1]!;
  assert.notEqual(t.amountWithoutVat, 3155858.71);
});

test("dedupeLatest keeps most recent", () => {
  const out = dedupeLatest(parseFeed(xml, "placsp").entries);
  assert.equal(out.length, 3);
  const a = out.find((e) => e.fileNumber === "2026/ETSAE0287/00001366E")!;
  assert.equal(a.updated, "2026-11-29T20:01:32.498+01:00");
});
