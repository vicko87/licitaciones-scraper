import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { analyzeTender, type Analysis } from "./analyze.js";
import { dedupeLatest } from "./codice.js";
import { fetchTenderDocs, safeName } from "./docs.js";
import { loadArchive, walkFeed } from "./feeds.js";
import { publicationDate, selectTenders, topicMatch } from "./filter.js";
import { writeReport, type ResultRow } from "./report.js";
import type { Source, Tender } from "./types.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const { values } = parseArgs({
  options: {
    date: { type: "string", default: process.env.TARGET_DATE || "2026-11-24" },
    max: { type: "string", default: process.env.MAX_AMOUNT || "70000" },
    concurrency: { type: "string", default: process.env.CONCURRENCY || "3" },
  },
});
const date = values.date!;
const maxAmount = Number(values.max);
const concurrency = Math.max(1, Number(values.concurrency));

function dayBefore(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return `${t.toISOString().slice(0, 10)}T00:00:00`;
}

async function pool<T, R>(items: T[], n: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]!, i);
      }
    }),
  );
  return results;
}

async function analyzeCached(t: Tender, i: number, total: number): Promise<ResultRow> {
  const cacheDir = "data/analysis";
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = join(cacheDir, `${safeName(t.fileNumber || t.id)}.json`);
  const warnings: string[] = [];
  let analysis: Analysis | null = null;

  if (existsSync(cacheFile)) {
    analysis = JSON.parse(readFileSync(cacheFile, "utf8")) as Analysis;
  } else if (t.source === "minor" && !t.docs.some((d) => d.kind === "PCAP" || d.kind === "PPT")) {
    warnings.push("contrato menor sin pliegos publicados");
  } else {
    const docs = await fetchTenderDocs(t);
    const r = await analyzeTender(t, docs);
    if (r.analysis) {
      analysis = r.analysis;
      writeFileSync(cacheFile, JSON.stringify(analysis, null, 2));
    } else {
      warnings.push(`analysis failed: ${r.error}`);
    }
  }
  console.log(`[analyze ${i + 1}/${total}] ${t.fileNumber} ${analysis ? "ok" : warnings.join("; ")}`);
  return { tender: t, publicationDate: publicationDate(t)!, topicReason: topicMatch(t).reason, analysis, warnings };
}

/**
 * Entries for one source. If the monthly open-data ZIP was extracted to data/zip/<source>,
 * read it and walk the live feed only back to the archive's newest entry; else walk the feed.
 */
async function loadSource(source: Source, stopBefore: string): Promise<Tender[]> {
  const dir = join("data/zip", source);
  if (!existsSync(dir)) return walkFeed(source, stopBefore);
  const archive = loadArchive(dir, source, stopBefore.slice(0, 10).replace(/-/g, ""));
  const newest = archive.map((t) => t.updated).sort().at(-1);
  console.log(`[${source}] archive entries=${archive.length} newest=${newest}`);
  const live = await walkFeed(source, newest ?? stopBefore);
  return [...archive, ...live];
}

async function main() {
  console.log(`Target date ${date}, max ${maxAmount} EUR (without VAT)`);
  const stopBefore = dayBefore(date);
  const sources: Source[] = ["placsp", "aggregated", "minor"];
  const all = (await Promise.all(sources.map((s) => loadSource(s, stopBefore)))).flat();
  const tenders = dedupeLatest(all);
  const { selected, discarded } = selectTenders(tenders, date, maxAmount);
  console.log(`Parsed ${tenders.length} tenders; selected ${selected.length}; discarded ${discarded.length}`);

  const rows = await pool(selected, concurrency, (t, i) => analyzeCached(t, i, selected.length));
  const paths = await writeReport(date, rows, discarded);
  const minor = rows.filter((r) => r.tender.source === "minor").length;
  console.log(`Done: ${rows.length - minor} tenders, ${minor} minor contracts, ${discarded.length} discarded`);
  console.log(`Outputs:\n  ${paths.md}\n  ${paths.json}\n  ${paths.csv}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
