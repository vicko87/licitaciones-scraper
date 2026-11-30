import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Analysis } from "./analyze.js";
import type { Discarded } from "./filter.js";
import type { Tender } from "./types.js";

export interface ResultRow {
  tender: Tender;
  publicationDate: string;
  topicReason: string;
  analysis: Analysis | null;
  warnings: string[];
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const eur = (n: number | null | undefined) =>
  n == null ? "n/d" : `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

function renderRow(r: ResultRow): string {
  const t = r.tender;
  const a = r.analysis;
  const out: string[] = [
    `### ${t.fileNumber} — [${t.title}](${t.link})`,
    "",
    `- **Órgano de contratación:** ${t.authority}`,
    `- **Expediente:** ${t.fileNumber}`,
    `- **Estado:** ${t.status} · **Publicada:** ${r.publicationDate} · **Fuente:** ${t.source}`,
    `- **Importe (XML):** ${eur(t.amountWithoutVat)} sin IVA · ${eur(t.amountWithVat)} con IVA`,
    `- **CPV:** ${t.cpvs.join(", ") || "n/d"} · **Motivo de inclusión:** ${r.topicReason}`,
    "",
  ];
  if (a) {
    out.push(
      "#### Qué piden", "", a.what_they_ask, "",
      "#### Cuánto pagan", "",
      `- Importe sin IVA: ${eur(a.payment.amount_without_vat)}`,
      `- Importe con IVA: ${eur(a.payment.amount_with_vat)}`,
      `- Duración: ${a.payment.duration}`,
      `- Prórrogas: ${a.payment.extensions}`,
      `- Forma de pago: ${a.payment.payment_terms}`, "",
      "#### Baremo", "",
      "| Criterio | Puntos | Cómo se calcula |",
      "|---|---|---|",
      ...a.scoring.map((s) => `| ${cell(s.criterion)} | ${cell(s.points)} | ${cell(s.how_calculated)} |`),
      "",
      `**Fórmula del precio:** ${a.price_formula}`, "",
      `**Baja temeraria / anormalidad:** ${a.abnormally_low_bid}`, "",
      "#### Cierre", "",
      `- Fecha y hora: ${a.deadline.date_time}`,
      `- Dónde se presenta: ${a.deadline.submission_place}`, "",
    );
  } else if (t.deadlineDate) {
    out.push(`- **Cierre (XML):** ${t.deadlineDate} ${t.deadlineTime ?? ""}`.trim(), "");
  }
  const warnings = [...r.warnings, ...(a?.warnings ?? [])];
  if (warnings.length) out.push("<details><summary>Avisos</summary>", "", ...warnings.map((w) => `- ${w}`), "", "</details>", "");
  return out.join("\n");
}

export function renderMarkdown(date: string, rows: ResultRow[]): string {
  const main = rows.filter((r) => r.tender.source !== "minor");
  const minor = rows.filter((r) => r.tender.source === "minor");
  return [
    `# Licitaciones TI publicadas el ${date}`,
    "",
    `Desarrollo web, software e IA · importe < 70.000 € sin IVA · ${main.length} licitaciones · ${minor.length} contratos menores`,
    "",
    "## Licitaciones",
    "",
    ...(main.length ? main.map(renderRow) : ["_Ninguna._", ""]),
    "## Contratos menores",
    "",
    ...(minor.length ? minor.map(renderRow) : ["_Ninguno._", ""]),
  ].join("\n");
}

const csvField = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function renderCsv(discarded: Discarded[]): string {
  const header = "source,fileNumber,title,authority,amountWithoutVat,cpvs,reason,link";
  const lines = discarded.map(({ tender: t, reason }) =>
    [t.source, t.fileNumber, t.title, t.authority, t.amountWithoutVat?.toString() ?? "", t.cpvs.join(";"), reason, t.link]
      .map(csvField)
      .join(","),
  );
  return [header, ...lines].join("\n") + "\n";
}

export async function writeReport(
  date: string,
  rows: ResultRow[],
  discarded: Discarded[],
  outDir = "out",
): Promise<{ json: string; md: string; csv: string }> {
  mkdirSync(outDir, { recursive: true });
  const paths = {
    json: join(outDir, `tenders-${date}.json`),
    md: join(outDir, `tenders-${date}.md`),
    csv: join(outDir, `discarded-${date}.csv`),
  };
  writeFileSync(paths.json, JSON.stringify({ date, count: rows.length, rows }, null, 2));
  writeFileSync(paths.md, renderMarkdown(date, rows));
  writeFileSync(paths.csv, renderCsv(discarded));
  return paths;
}
