import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractPdfText, fetchTenderDocs } from "../src/docs.js";
import type { Tender } from "../src/types.js";

const tender: Tender = {
  id: "t1", source: "placsp", updated: "2026-11-25T10:00:00Z", fileNumber: "2026/EXP 1", status: "PUB",
  authority: "A", title: "T", link: "https://x", amountWithoutVat: 1, amountWithVat: 1, estimatedValue: null,
  cpvs: [], duration: null, extensions: null, awardingCriteria: null, deadlineDate: null, deadlineTime: null,
  notices: [],
  docs: [
    { kind: "PCAP", name: "pcap.pdf", url: "https://docs.test/pcap" },
    { kind: "OTHER", name: "anexo.docx", url: "https://docs.test/anexo" },
  ],
};

test("extractPdfText reads text and flags blank pages", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const p1 = pdf.addPage();
  for (let i = 0; i < 5; i++) {
    p1.drawText("Pliego de clausulas administrativas particulares", { x: 40, y: 700 - i * 20, size: 12, font });
  }
  pdf.addPage();
  const file = join(mkdtempSync(join(tmpdir(), "docs-")), "t.pdf");
  writeFileSync(file, await pdf.save());
  const out = await extractPdfText(file);
  assert.equal(out.pages.length, 2);
  assert.ok(out.pages[0]!.includes("Pliego"));
  assert.deepEqual(out.scannedPages, [2]);
});

test("fetchTenderDocs handles html response", async () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-"));
  const out = await fetchTenderDocs(tender, {
    dir,
    fetchBytes: async () => ({ contentType: "text/html", bytes: new TextEncoder().encode("<html>") }),
  });
  assert.equal(out.length, 1);
  assert.match(out[0]!.error ?? "", /not a pdf/);
  assert.deepEqual(out[0]!.pages, []);
});

test("cacheKey differs for tenders sharing a file number", async () => {
  const { cacheKey } = await import("../src/docs.js");
  const a = { ...tender, id: "https://contrataciondelestado.es/sindicacion/licitacionesPerfilContratante/111", fileNumber: "1/2026" };
  const b = { ...tender, id: "https://contrataciondelestado.es/sindicacion/licitacionesPerfilContratante/222", fileNumber: "1/2026" };
  assert.notEqual(cacheKey(a), cacheKey(b));
  assert.match(cacheKey(a), /^[\w.-]+$/);
});

test("fetchTenderDocs handles 404", async () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-"));
  const out = await fetchTenderDocs(tender, {
    dir,
    fetchBytes: async () => {
      throw new Error("HTTP 404");
    },
  });
  assert.equal(out.length, 1);
  assert.match(out[0]!.error ?? "", /404/);
});
