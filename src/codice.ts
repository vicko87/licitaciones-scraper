import * as cheerio from "cheerio";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import type { DocRef, FeedPage, Notice, Source, Tender } from "./types.js";

/** Escape a namespaced tag name ("cbc:Name") for a cheerio selector. */
const q = (tag: string) => tag.replace(/:/g, "\\:");

/** Direct child element with the given namespaced name. */
function child($: CheerioAPI, el: Cheerio<AnyNode>, tag: string): Cheerio<AnyNode> {
  return el.children(q(tag));
}

function text(el: Cheerio<AnyNode>): string | null {
  const t = el.first().text().trim();
  return t === "" ? null : t;
}

function num(el: Cheerio<AnyNode>): number | null {
  const t = text(el);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function flatten(el: Cheerio<AnyNode>): string | null {
  if (el.length === 0) return null;
  const parts: string[] = [];
  el.each((_, node) => {
    const t = cheerio.load(node, { xml: true }).root().text().replace(/\s+/g, " ").trim();
    if (t) parts.push(t);
  });
  return parts.length ? parts.join(" | ") : null;
}

function parseEntry($: CheerioAPI, entry: Cheerio<AnyNode>, source: Source): Tender {
  const status = child($, entry, "cac-place-ext:ContractFolderStatus");
  const project = child($, status, "cac:ProcurementProject");
  const budget = child($, project, "cac:BudgetAmount");
  const party = child($, child($, status, "cac-place-ext:LocatedContractingParty"), "cac:Party");
  const tendering = child($, status, "cac:TenderingProcess");
  const deadline = child($, tendering, "cac:TenderSubmissionDeadlinePeriod");
  const period = child($, project, "cac:PlannedPeriod");

  const cpvs = new Set<string>();
  status.find(q("cbc:ItemClassificationCode")).each((_, el) => {
    const c = $(el).text().trim();
    if (c) cpvs.add(c);
  });

  const durEl = child($, period, "cbc:DurationMeasure");
  const durVal = text(durEl);
  const duration = durVal ? `${durVal} ${durEl.attr("unitCode") ?? ""}`.trim() : null;

  const notices: Notice[] = [];
  status.find(q("cac-place-ext:ValidNoticeInfo")).each((_, el) => {
    const n = $(el);
    const type = text(n.find(q("cbc-place-ext:NoticeTypeCode")));
    n.find(q("cbc:IssueDate")).each((_, d) => {
      const issueDate = $(d).text().trim();
      if (type && issueDate) notices.push({ type, issueDate });
    });
  });

  const docs: DocRef[] = [];
  const kinds: [string, DocRef["kind"]][] = [
    ["cac:LegalDocumentReference", "PCAP"],
    ["cac:TechnicalDocumentReference", "PPT"],
    ["cac:AdditionalDocumentReference", "OTHER"],
  ];
  for (const [tag, kind] of kinds) {
    child($, status, tag).each((_, el) => {
      const d = $(el);
      const url = text(d.find(q("cbc:URI")));
      if (url) docs.push({ kind, name: text(child($, d, "cbc:ID")) ?? kind, url });
    });
  }

  return {
    id: text(child($, entry, "id")) ?? "",
    source,
    updated: text(child($, entry, "updated")) ?? "",
    fileNumber: text(child($, status, "cbc:ContractFolderID")) ?? "",
    status: text(child($, status, "cbc-place-ext:ContractFolderStatusCode")) ?? "",
    authority: text(child($, child($, party, "cac:PartyName"), "cbc:Name")) ?? "",
    title: text(child($, project, "cbc:Name")) ?? text(child($, entry, "title")) ?? "",
    link: child($, entry, "link").first().attr("href") ?? "",
    amountWithoutVat: num(child($, budget, "cbc:TaxExclusiveAmount")),
    amountWithVat: num(child($, budget, "cbc:TotalAmount")),
    estimatedValue: num(child($, budget, "cbc:EstimatedOverallContractAmount")),
    cpvs: [...cpvs],
    duration,
    extensions: flatten(child($, project, "cac:ContractExtension")),
    awardingCriteria: flatten(status.find(q("cac:AwardingCriteria"))),
    deadlineDate: text(child($, deadline, "cbc:EndDate")),
    deadlineTime: text(child($, deadline, "cbc:EndTime")),
    notices,
    docs,
  };
}

export function parseFeed(xml: string, source: Source): FeedPage {
  const $ = cheerio.load(xml, { xml: true });
  const entries: Tender[] = [];
  $("feed > entry").each((_, el) => {
    entries.push(parseEntry($, $(el), source));
  });
  const next = $('feed > link[rel="next"]').attr("href") ?? null;
  const updated = entries.map((e) => e.updated).filter(Boolean).sort();
  return { entries, next, oldestUpdated: updated[0] ?? null };
}

/** Keep only the most recent version (by `updated`) of each tender id. */
export function dedupeLatest(tenders: Tender[]): Tender[] {
  const byId = new Map<string, Tender>();
  for (const t of tenders) {
    const prev = byId.get(t.id);
    if (!prev || Date.parse(t.updated) > Date.parse(prev.updated)) byId.set(t.id, t);
  }
  return [...byId.values()];
}
