import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import type { DocRef, Tender } from "./types.js";

export interface DocText {
  doc: DocRef;
  path: string | null;
  pages: string[];
  /** 1-based page numbers with (almost) no extractable text */
  scannedPages: number[];
  error: string | null;
}

const SCANNED_MIN_CHARS = 50;

export async function extractPdfText(path: string): Promise<{ pages: string[]; scannedPages: number[] }> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path)));
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = text as string[];
  const scannedPages = pages
    .map((p, i) => (p.replace(/\s/g, "").length < SCANNED_MIN_CHARS ? i + 1 : 0))
    .filter((n) => n > 0);
  return { pages, scannedPages };
}

async function defaultFetchBytes(url: string): Promise<{ contentType: string; bytes: Uint8Array }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { contentType: res.headers.get("content-type") ?? "", bytes: new Uint8Array(await res.arrayBuffer()) };
}

const isPdf = (contentType: string, bytes: Uint8Array) =>
  contentType.includes("application/pdf") || new TextDecoder().decode(bytes.slice(0, 4)) === "%PDF";

export const safeName = (s: string) => s.replace(/[^\w.-]+/g, "_");

/** Unique, filesystem-safe cache key: file numbers are reused across authorities, atom ids are not. */
export const cacheKey = (t: Tender) => safeName(`${t.source}-${t.id.split("/").pop() || t.id}`);

/** Download and extract PCAP and PPT documents of a tender. Never throws. */
export async function fetchTenderDocs(
  t: Tender,
  opts: { dir?: string; fetchBytes?: typeof defaultFetchBytes } = {},
): Promise<DocText[]> {
  const dir = join(opts.dir ?? "data/docs", cacheKey(t));
  const fetchBytes = opts.fetchBytes ?? defaultFetchBytes;
  mkdirSync(dir, { recursive: true });
  const counters: Record<string, number> = {};
  const out: DocText[] = [];

  for (const doc of t.docs.filter((d) => d.kind === "PCAP" || d.kind === "PPT")) {
    counters[doc.kind] = (counters[doc.kind] ?? 0) + 1;
    const path = join(dir, `${doc.kind}-${counters[doc.kind]}.pdf`);
    try {
      if (!existsSync(path)) {
        const { contentType, bytes } = await fetchBytes(doc.url);
        if (!isPdf(contentType, bytes)) {
          out.push({ doc, path: null, pages: [], scannedPages: [], error: `not a pdf (${contentType || "unknown"})` });
          continue;
        }
        writeFileSync(path, bytes);
      }
      const { pages, scannedPages } = await extractPdfText(path);
      out.push({ doc, path, pages, scannedPages, error: null });
    } catch (err) {
      out.push({ doc, path: null, pages: [], scannedPages: [], error: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}
