import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderMarkdown, renderCsv, writeReport, type ResultRow } from "../src/report.js";
import type { Analysis } from "../src/analyze.js";
import type { Tender } from "../src/types.js";

const base: Tender = {
  id: "t1", source: "placsp", updated: "2026-11-25T10:00:00Z", fileNumber: "EXP-1", status: "PUB",
  authority: "Ayuntamiento de Prueba", title: "Desarrollo de app", link: "https://placsp/t1",
  amountWithoutVat: 45000, amountWithVat: 54450, estimatedValue: null, cpvs: ["72212000", "72413000"],
  duration: null, extensions: null, awardingCriteria: null, deadlineDate: null, deadlineTime: null, notices: [], docs: [],
};
const analysis: Analysis = {
  what_they_ask: "Desarrollar una app.",
  payment: { amount_without_vat: 45000, amount_with_vat: 54450, duration: "12 meses", extensions: "No", payment_terms: "Mensual" },
  scoring: [
    { criterion: "Precio a|b", points: "60", how_calculated: "P = 60 * min/oferta" },
    { criterion: "Calidad", points: "40", how_calculated: "Juicio de valor" },
  ],
  price_formula: "P = 60 * min/oferta",
  abnormally_low_bid: "Art. 85 RGLCAP",
  deadline: { date_time: "10/12/2026 14:00", submission_place: "PLACSP" },
  warnings: [],
};
const rows: ResultRow[] = [
  { tender: { ...base, status: "ANUL" }, publicationDate: "2026-11-24", topicReason: "cpv 72212000", analysis, warnings: [] },
  { tender: { ...base, id: "m1", source: "minor", fileNumber: "MEN-1", title: "Web menor" }, publicationDate: "2026-11-24", topicReason: "title: web", analysis: null, warnings: [] },
];

test("renderMarkdown sections", () => {
  const md = renderMarkdown("2026-11-24", rows);
  assert.ok(md.indexOf("## Licitaciones") < md.indexOf("## Contratos menores"));
  for (const s of ["EXP-1", "Ayuntamiento de Prueba", "[Desarrollo de app](https://placsp/t1)", "Qué piden", "Cuánto pagan", "Baremo", "Cierre", "| Criterio | Puntos | Cómo se calcula |", "ANUL", "MEN-1"]) {
    assert.ok(md.includes(s), s);
  }
});

test("renderMarkdown with failed analysis", () => {
  const md = renderMarkdown("2026-11-24", [{ ...rows[0]!, analysis: null, warnings: ["analysis failed: timeout"] }]);
  assert.ok(md.includes("EXP-1"));
  assert.ok(md.includes("analysis failed: timeout"));
});

test("renderMarkdown escapes pipes", () => {
  assert.ok(renderMarkdown("2026-11-24", rows).includes("Precio a\\|b"));
});

test("renderCsv", () => {
  const csv = renderCsv([{ tender: { ...base, title: 'Obra "grande", fase 2' }, reason: "off-topic" }]);
  const [header, line] = csv.trim().split("\n");
  assert.equal(header, "source,fileNumber,title,authority,amountWithoutVat,cpvs,reason,link");
  assert.ok(line!.includes('"Obra ""grande"", fase 2"'));
  assert.ok(line!.includes("72212000;72413000"));
});

test("writeReport writes parseable JSON with Analysis keys", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "report-"));
  const paths = await writeReport("2026-11-24", rows, [], outDir);
  const json = JSON.parse(readFileSync(paths.json, "utf8"));
  assert.deepEqual(Object.keys(json.rows[0].analysis), Object.keys(analysis));
  assert.ok(readFileSync(paths.md, "utf8").includes("EXP-1"));
  assert.ok(readFileSync(paths.csv, "utf8").startsWith("source,"));
});
