import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, ANALYSIS_SCHEMA } from "../src/analyze.js";
import type { DocText } from "../src/docs.js";
import type { Tender } from "../src/types.js";

const tender: Tender = {
  id: "t1", source: "placsp", updated: "2026-11-25T10:00:00Z", fileNumber: "EXP-2026/77", status: "PUB",
  authority: "Ayuntamiento de Prueba", title: "Desarrollo de app", link: "https://x",
  amountWithoutVat: 45000, amountWithVat: 54450, estimatedValue: 90000, cpvs: ["72212000"],
  duration: "12 MON", extensions: "Prórroga 12 meses", awardingCriteria: "Precio 60 | Calidad técnica 40",
  deadlineDate: "2026-12-10", deadlineTime: "14:00:00", notices: [], docs: [],
};
const pcap = { kind: "PCAP" as const, name: "pcap.pdf", url: "https://d/pcap" };

test("buildPrompt includes XML facts", () => {
  const p = buildPrompt(tender, []);
  for (const s of ["EXP-2026/77", "45000", "2026-12-10", "Precio 60 | Calidad técnica 40"]) assert.ok(p.includes(s), s);
});

test("buildPrompt includes full document text", () => {
  const pages = ["a".repeat(20000), "b".repeat(20000), "c".repeat(20000)];
  const docs: DocText[] = [{ doc: pcap, path: "data/docs/X/PCAP-1.pdf", pages, scannedPages: [], error: null }];
  const p = buildPrompt(tender, docs);
  for (const pg of pages) assert.ok(p.includes(pg));
  assert.ok(p.includes("--- PCAP page 2 ---"));
});

test("buildPrompt lists scanned pages", () => {
  const docs: DocText[] = [{ doc: pcap, path: "data/docs/X/PCAP-1.pdf", pages: ["x", "y", "z", "", ""], scannedPages: [4, 5], error: null }];
  const p = buildPrompt(tender, docs);
  assert.ok(p.includes("data/docs/X/PCAP-1.pdf"));
  assert.ok(p.includes("4, 5"));
  assert.match(p, /Read tool/);
});

test("buildPrompt notes failed docs", () => {
  const docs: DocText[] = [{ doc: pcap, path: null, pages: [], scannedPages: [], error: "not a pdf (text/html)" }];
  assert.ok(buildPrompt(tender, docs).includes("not a pdf (text/html)"));
});

test("ANALYSIS_SCHEMA required keys", () => {
  assert.deepEqual(ANALYSIS_SCHEMA.required, [
    "what_they_ask", "payment", "scoring", "price_formula", "abnormally_low_bid", "deadline", "warnings",
  ]);
});
