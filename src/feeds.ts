import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFeed } from "./codice.js";
import type { Source, Tender } from "./types.js";

export const FEEDS: Record<Source, string> = {
  placsp:
    "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom",
  aggregated:
    "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores.atom",
  minor:
    "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1143/contratosMenoresPerfilesContratantes.atom",
};

/**
 * Parse every .atom file of an extracted monthly open-data ZIP whose name carries a date
 * >= sinceDay ("YYYYMMDD"), plus the undated base file. Returns all entries, not deduped.
 */
export function loadArchive(dir: string, source: Source, sinceDay: string): Tender[] {
  const out: Tender[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".atom")) continue;
    const day = name.match(/_(\d{8})_\d{6}(?:_\d+)?\.atom$/)?.[1];
    if (day && day < sinceDay) continue;
    out.push(...parseFeed(readFileSync(join(dir, name), "utf8"), source).entries);
  }
  return out;
}

const sleep =(ms: number) => new Promise((r) => setTimeout(r, ms));

async function defaultFetchText(url: string): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < 2) await sleep(2000);
    }
  }
  throw lastErr;
}

/**
 * Follow `rel="next"` links from the live feed page backwards until a page whose
 * oldest entry is older than `stopBefore` (that page included). Returns all entries, not deduped.
 * The live first page is always fetched; paginated (timestamped) pages are cached on disk.
 */
export async function walkFeed(
  source: Source,
  stopBefore: string,
  opts: { cacheDir?: string; fetchText?: (url: string) => Promise<string> } = {},
): Promise<Tender[]> {
  const cacheDir = join(opts.cacheDir ?? "data/raw", source);
  const fetchText = opts.fetchText ?? defaultFetchText;
  mkdirSync(cacheDir, { recursive: true });
  const stop = Date.parse(stopBefore);

  const all: Tender[] = [];
  let url: string | null = FEEDS[source];
  let pageNo = 0;
  while (url) {
    pageNo++;
    const isFirst = url === FEEDS[source];
    const file = join(cacheDir, url.split("/").pop()!);
    let xml: string;
    if (!isFirst && existsSync(file)) {
      xml = readFileSync(file, "utf8");
    } else {
      xml = await fetchText(url);
      if (!isFirst) writeFileSync(file, xml);
    }
    const page = parseFeed(xml, source);
    all.push(...page.entries);
    console.log(`[${source}] page ${pageNo} entries=${page.entries.length} oldest=${page.oldestUpdated}`);
    if (!page.oldestUpdated || Date.parse(page.oldestUpdated) < stop) break;
    url = page.next;
  }
  return all;
}
