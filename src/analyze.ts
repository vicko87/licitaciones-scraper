import { resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { DocText } from "./docs.js";
import type { Tender } from "./types.js";

export interface Analysis {
  what_they_ask: string;
  payment: {
    amount_without_vat: number | null;
    amount_with_vat: number | null;
    duration: string;
    extensions: string;
    payment_terms: string;
  };
  scoring: { criterion: string; points: string; how_calculated: string }[];
  price_formula: string;
  abnormally_low_bid: string;
  deadline: { date_time: string; submission_place: string };
  warnings: string[];
}

const str = { type: "string" } as const;
const numOrNull = { type: ["number", "null"] } as const;

export const ANALYSIS_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#",
  type: "object",
  additionalProperties: false,
  required: ["what_they_ask", "payment", "scoring", "price_formula", "abnormally_low_bid", "deadline", "warnings"],
  properties: {
    what_they_ask: str,
    payment: {
      type: "object",
      additionalProperties: false,
      required: ["amount_without_vat", "amount_with_vat", "duration", "extensions", "payment_terms"],
      properties: {
        amount_without_vat: numOrNull,
        amount_with_vat: numOrNull,
        duration: str,
        extensions: str,
        payment_terms: str,
      },
    },
    scoring: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["criterion", "points", "how_calculated"],
        properties: { criterion: str, points: str, how_calculated: str },
      },
    },
    price_formula: str,
    abnormally_low_bid: str,
    deadline: {
      type: "object",
      additionalProperties: false,
      required: ["date_time", "submission_place"],
      properties: { date_time: str, submission_place: str },
    },
    warnings: { type: "array", items: str },
  },
};

const INSTRUCTIONS = `You are extracting data from Spanish public tender documents (PCAP = administrative clauses, PPT = technical specifications).
Return the structured output only. Write every field value in Spanish.

Rules:
- Use ONLY what the documents and the XML facts state. Never invent. If something is not found, write "No consta en los pliegos" in that field and add a warning.
- For amounts and dates prefer the XML facts; if the documents disagree, add a warning describing the discrepancy.
- what_they_ask: object of the contract and the work requested, 3-4 lines.
- payment: amounts without and with VAT, duration, extensions (prórrogas), payment terms (forma de pago: e.g. mensual, a la finalización, por hitos, contra factura).
- scoring: EVERY award criterion, including price, with its maximum points and how it is calculated. For formula-based criteria copy the formula as written.
- price_formula: the exact price scoring formula as written in the PCAP, with its variables explained.
- abnormally_low_bid: the criterion to identify abnormally low bids (ofertas anormalmente bajas / baja temeraria), quoting the PCAP rule or the article it refers to.
- deadline: exact date and time of the submission deadline and where/how bids are submitted (e.g. electronically via the Plataforma de Contratación del Sector Público).
- warnings: list every missing field, discrepancy, unreadable document or scanned page you could not read.`;

function xmlFacts(t: Tender): string {
  const lines = [
    `File number (expediente): ${t.fileNumber}`,
    `Title: ${t.title}`,
    `Contracting authority: ${t.authority}`,
    `Status: ${t.status}`,
    `Base budget without VAT: ${t.amountWithoutVat ?? "n/a"}`,
    `Base budget with VAT: ${t.amountWithVat ?? "n/a"}`,
    `Estimated value: ${t.estimatedValue ?? "n/a"}`,
    `CPV: ${t.cpvs.join(", ") || "n/a"}`,
    `Duration: ${t.duration ?? "n/a"}`,
    `Extensions (XML): ${t.extensions ?? "n/a"}`,
    `Award criteria (XML): ${t.awardingCriteria ?? "n/a"}`,
    `Submission deadline (XML): ${t.deadlineDate ?? "n/a"} ${t.deadlineTime ?? ""}`.trim(),
    `Link: ${t.link}`,
  ];
  return lines.join("\n");
}

export function buildPrompt(t: Tender, docs: DocText[]): string {
  const parts = [INSTRUCTIONS, "", "## XML facts", xmlFacts(t), ""];
  if (docs.length === 0) parts.push("## Documents", "No PCAP/PPT documents were published for this tender. Add a warning.", "");
  for (const d of docs) {
    parts.push(`## Document ${d.doc.kind}: ${d.doc.name}`);
    if (d.error) {
      parts.push(`This document could not be read: ${d.error}. Add a warning.`, "");
      continue;
    }
    if (d.scannedPages.length && d.path) {
      parts.push(
        `Pages ${d.scannedPages.join(", ")} have no extractable text (probably scanned). ` +
          `Use the Read tool on the PDF to read them visually: ${d.path} (absolute path: ${resolve(d.path)}).`,
      );
    }
    d.pages.forEach((page, i) => parts.push(`--- ${d.doc.kind} page ${i + 1} ---`, page));
    parts.push("");
  }
  return parts.join("\n");
}

export async function analyzeTender(
  t: Tender,
  docs: DocText[],
): Promise<{ analysis: Analysis | null; error: string | null }> {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // subscription mode: use the local Claude Code login
  try {
    let error = "no result message";
    for await (const msg of query({
      prompt: buildPrompt(t, docs),
      options: {
        cwd: process.cwd(),
        env,
        settingSources: [],
        tools: ["Read"],
        allowedTools: ["Read"],
        permissionMode: "dontAsk",
        maxTurns: 30,
        ...(process.env.CLAUDE_MODEL ? { model: process.env.CLAUDE_MODEL } : {}),
        outputFormat: { type: "json_schema", schema: ANALYSIS_SCHEMA },
      },
    })) {
      if (msg.type !== "result") continue;
      if (msg.subtype === "success" && !msg.is_error && msg.structured_output) {
        return { analysis: msg.structured_output as Analysis, error: null };
      }
      error = `result ${msg.subtype}${msg.is_error ? " (is_error)" : ""}`;
    }
    return { analysis: null, error };
  } catch (err) {
    return { analysis: null, error: err instanceof Error ? err.message : String(err) };
  }
}
