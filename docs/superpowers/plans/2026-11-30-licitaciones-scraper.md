# IT Tenders Scraper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CLI that lists every Spanish public tender published on a given date (default 2026-11-24) about web/software/AI with base budget < €70,000, and extracts four blocks (what they ask, payment, scoring, deadline) from its PCAP/PPT documents.

**Architecture:** Deterministic pipeline: PLACSP ATOM feeds → CODICE parsing → filter (date/topic/amount) → document download + PDF text extraction → one Claude Agent SDK `query()` per tender with JSON-Schema structured output → JSON/Markdown/CSV report. Every stage caches to disk.

**Tech Stack:** Node 22, TypeScript (ESM, NodeNext), `tsx`, `cheerio` (XML mode), `unpdf`, `@anthropic-ai/claude-agent-sdk`, `node:test`; `pdf-lib` (dev, test fixtures only).

**Spec:** `docs/superpowers/specs/2026-11-30-licitaciones-scraper-design.md`

## Global Constraints

- JSON keys, code identifiers and documentation in **English**; extracted field values may be Spanish.
- Feeds (exact URLs):
  - placsp: `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom`
  - aggregated: `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores.atom`
  - minor: `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1143/contratosMenoresPerfilesContratantes.atom`
- HTTP only through Node `fetch` (not curl).
- Amount rule: `amountWithoutVat < 70000` (strict), whole file, lots not split.
- Agent SDK in subscription mode: never set `ANTHROPIC_API_KEY`; if it is set in the environment, delete it from the env passed to the SDK. Pass `settingSources: []` so the user's CLAUDE.md, hooks, plugins and skills are not loaded into the extraction agent.
- Never invent document data: missing → `warnings` entry.
- Tests: `node --import tsx --test test/*.test.ts` (script `npm test`).
- The directory is not a git repo; "Commit" steps are skipped unless the user initializes one.

## Review Focus

1. **Tender with no `TaxExclusiveAmount`** → not silently dropped: goes to discarded CSV with reason `amount missing` (test in Task 3).
2. **Same tender on several feed pages** → only the latest `<updated>` version survives (test in Task 1).
3. **Amount exactly 70000** → excluded; **"IA" as substring** (`media`, `materias`, `guia`) must not match while `"Plataforma de IA"` and `"Aplicación"` do (tests in Task 3).
4. **Document URL returning HTML / 404 / non-PDF (.docx, .zip)** → no crash; the tender keeps going with a warning and the agent works from XML data (test in Task 4).
5. **Agent run fails or returns no `structured_output`** → the tender still appears in the report with `analysis: null` and warning `analysis failed: <reason>` (test in Task 6).

---

### Task 1: Types and CODICE parser

**Files:**
- Modify: `package.json` (add `"test": "node --import tsx --test test/*.test.ts"`), `.gitignore` (add `data/`, `out/`)
- Create: `src/types.ts`, `src/codice.ts`, `test/fixtures/feed-sample.atom`, `test/codice.test.ts`

**Interfaces:**
- Produces (`src/types.ts`):
```ts
export type Source = "placsp" | "aggregated" | "minor";
export interface Notice { type: string; issueDate: string }            // type e.g. "DOC_CN", date "YYYY-MM-DD"
export interface DocRef { kind: "PCAP" | "PPT" | "OTHER"; name: string; url: string }
export interface Tender {
  id: string; source: Source; updated: string;                         // atom <id>, <updated> ISO
  fileNumber: string; status: string; authority: string; title: string; link: string;
  amountWithoutVat: number | null; amountWithVat: number | null; estimatedValue: number | null;
  cpvs: string[];                                                       // project + lots, deduped
  duration: string | null;                                              // e.g. "6 MON"
  extensions: string | null;                                            // text of cac:ContractExtension
  awardingCriteria: string | null;                                      // flattened text of cac:AwardingCriteria
  deadlineDate: string | null; deadlineTime: string | null;
  notices: Notice[]; docs: DocRef[];
}
export interface FeedPage { entries: Tender[]; next: string | null; oldestUpdated: string | null }
```
- Produces (`src/codice.ts`): `parseFeed(xml: string, source: Source): FeedPage`, `dedupeLatest(tenders: Tender[]): Tender[]`

- [ ] **Step 1: Create the fixture** — download the live placsp feed once with a Node one-liner and save 3 `<entry>` blocks (wrapped in the original `<feed>` root with its namespaces and its `rel="next"` link) to `test/fixtures/feed-sample.atom`. Pick: one with `DOC_CN`, PCAP and PPT; one with lots (`cac:ProcurementProjectLot`); one with status `ADJ`. Then copy the first entry with an older `<updated>` as a 4th entry (duplicate id).

- [ ] **Step 2: Write failing tests** in `test/codice.test.ts`:
  - `parseFeed parses basic fields`: for the first entry, assert `fileNumber`, `authority`, `title`, `link` start with `https://contrataciondelestado.es/wps/poc?uri=deeplink:detalle_licitacion`, `amountWithoutVat` is a number, `cpvs.length > 0`, `notices` contains an item with `type === "DOC_CN"` and `/^\d{4}-\d{2}-\d{2}$/` date, `docs` has one `PCAP` and one `PPT` with `url` starting `https://`, `&amp;` decoded to `&`.
  - `parseFeed reads next link`: `next` matches `/Completo3_\d{8}_\d{6}\.atom$/`; `oldestUpdated` equals the minimum `<updated>` in the fixture.
  - `parseFeed collects lot CPVs`: the lots entry's `cpvs` includes CPVs from lots, no duplicates.
  - `dedupeLatest keeps most recent`: 4 parsed → 3 after dedupe; surviving duplicate has the newer `updated`.

- [ ] **Step 3: Run** `npm test` → FAIL (module not found).

- [ ] **Step 4: Implement** `parseFeed` with `cheerio.load(xml, { xml: true })`; select namespaced tags by escaping the colon (`$("cbc\\:ContractFolderID")`). Scope project-level fields to the direct `cac:ProcurementProject` child of `cac-place-ext:ContractFolderStatus` so lot amounts don't overwrite totals. Numbers via `Number()`, `null` when absent. Doc kind: `LegalDocumentReference`→PCAP, `TechnicalDocumentReference`→PPT, `AdditionalDocumentReference`→OTHER.

- [ ] **Step 5: Run** `npm test` → PASS; `npm run typecheck` → no errors.

---

### Task 2: Feed walker with cache

**Files:**
- Create: `src/feeds.ts`, `test/feeds.test.ts`

**Interfaces:**
- Consumes: `parseFeed`, `Source`, `Tender`
- Produces: `FEEDS: Record<Source, string>`; `walkFeed(source: Source, stopBefore: string, opts?: { cacheDir?: string; fetchText?: (url: string) => Promise<string> }): Promise<Tender[]>` — follows `next` until a page's `oldestUpdated < stopBefore` (that page included), returns all entries (not deduped). Cache file name = last path segment of the URL under `data/raw/<source>/`. The first (live) page is **never** read from cache; paginated pages (timestamped names) are.

- [ ] **Step 1: Write failing tests** with an injected `fetchText` serving 3 fake pages (minimal `<feed>` XML with `<entry>`s and `rel="next"` links) and a temp `cacheDir`:
  - `walkFeed stops after the page older than stopBefore`: pages' oldest updated = `2026-11-28`, `2026-11-24T10:00`, `2026-11-21`; `stopBefore = "2026-11-23T00:00:00"` → fetches 3 pages, not a 4th.
  - `walkFeed uses cache for paginated pages`: second call → `fetchText` invoked only for the first URL.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `walkFeed`; default `fetchText` uses `fetch`, throws on `!res.ok`, retries 2 times with 2 s delay. Log one line per page (`[placsp] page 3 oldest=...`).
- [ ] **Step 4: Run** → PASS.

---

### Task 3: Filter (date, topic, amount)

**Files:**
- Create: `src/filter.ts`, `test/filter.test.ts`

**Interfaces:**
- Consumes: `Tender`
- Produces:
  - `publicationDate(t: Tender): string | null` — earliest `DOC_CN` issueDate; if none, earliest notice of any type except `DOC_PIN`; else `null`.
  - `topicMatch(t: Tender): { match: boolean; reason: string }`
  - `selectTenders(ts: Tender[], date: string, maxAmount: number): { selected: Tender[]; discarded: { tender: Tender; reason: string }[] }` — only tenders whose `publicationDate === date` appear in either list; `selected` = topic match AND `amountWithoutVat !== null && amountWithoutVat < maxAmount`. Discard reasons: `"off-topic"`, `"amount >= max"`, `"amount missing"`. Undatable minor contracts go to discarded with reason `"no publication date"`.

- [ ] **Step 1: Write failing tests** (build `Tender`s with a `makeTender(overrides)` helper in the test):
  - `publicationDate prefers earliest DOC_CN`: notices `[DOC_CD 2026-11-29, DOC_CN 2026-11-25, DOC_CN 2026-11-24]` → `"2026-11-24"`.
  - `publicationDate ignores DOC_PIN`: `[DOC_PIN 2026-11-01, DOC_CD 2026-11-24]` → `"2026-11-24"`.
  - `topicMatch` true for titles: `"Desarrollo de una aplicación móvil"`, `"Plataforma de IA para atención ciudadana"`, `"Mantenimiento evolutivo del portal web"`, `"Servicio de chatbot"`; true for title `"Servicios varios"` with cpv `"72212000"`; true for `"Implantación de plataforma"` with cpv `"72000000"`.
  - `topicMatch` false for: `"Suministro de material de guía y medios audiovisuales"` (no IT CPV), `"Obras de mejora en el museo"` cpv `45000000`, `"Adquisición de licencias Microsoft"` cpv `48000000`, `"Servicio de ciberseguridad"` cpv `72000000`.
  - `selectTenders amount boundaries`: 69999.99 → selected; 70000 → discarded `"amount >= max"`; null → discarded `"amount missing"`.
  - `selectTenders ignores other dates`: tender published 2026-11-25 is in neither list.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with the rules in the spec's "Topic filter" section; normalize with `normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()`; whole-word matches via `\b`. Out-of-scope terms: `licencia`, `suministro de equipos`, `ordenadores`, `ciberseguridad`, `hosting`, `alojamiento`, `cloud`, `microinformatic`; a title containing one of them is excluded unless it also contains a strong term from rule (b) or `desarrollo`/`implantacion`. `reason` names the rule that fired (e.g. `"cpv 72212000"`, `"title: aplicacion"`, `"excluded: licencia"`).
- [ ] **Step 4: Run** → PASS.

---

### Task 4: Document download and text extraction

**Files:**
- Modify: `package.json` (deps `unpdf`; devDep `pdf-lib`)
- Create: `src/docs.ts`, `test/docs.test.ts`

**Interfaces:**
- Consumes: `Tender`, `DocRef`
- Produces:
  - `interface DocText { doc: DocRef; path: string | null; pages: string[]; scannedPages: number[]; error: string | null }` (pages 1-based in `scannedPages`)
  - `extractPdfText(path: string): Promise<{ pages: string[]; scannedPages: number[] }>` — page with `< 50` non-whitespace chars → scanned.
  - `fetchTenderDocs(t: Tender, opts?: { dir?: string; fetchBytes?: (url: string) => Promise<{ contentType: string; bytes: Uint8Array }> }): Promise<DocText[]>` — only `PCAP` and `PPT` docs; saved to `data/docs/<safe fileNumber>/<kind>-<n>.pdf`; skips download if the file exists; non-PDF (content type not `application/pdf` and bytes not starting with `%PDF`) → `error: "not a pdf (<contentType>)"`, `pages: []`; fetch failure → `error` with message. Never throws.

- [ ] **Step 1: Write failing tests**:
  - `extractPdfText reads text and flags blank pages`: build a 2-page PDF with `pdf-lib` (page 1 text `"Pliego de cláusulas administrativas particulares"` repeated 5 times, page 2 blank) into a temp file → `pages[0]` contains `"Pliego"`, `scannedPages` deep-equals `[2]`.
  - `fetchTenderDocs handles html response`: injected `fetchBytes` returns `text/html` → one `DocText` with `error` matching `/not a pdf/`, no throw.
  - `fetchTenderDocs handles 404`: injected `fetchBytes` rejects → `error` set, no throw.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with `getDocumentProxy` + `extractText(pdf, { mergePages: false })` from `unpdf`.
- [ ] **Step 4: Run** → PASS.

---

### Task 5: Agent analysis

**Files:**
- Modify: `package.json` (dep `@anthropic-ai/claude-agent-sdk`)
- Create: `src/analyze.ts`, `test/analyze.test.ts`

**Interfaces:**
- Consumes: `Tender`, `DocText`
- Produces:
  - `interface Analysis { what_they_ask: string; payment: { amount_without_vat: number | null; amount_with_vat: number | null; duration: string; extensions: string; payment_terms: string }; scoring: { criterion: string; points: string; how_calculated: string }[]; price_formula: string; abnormally_low_bid: string; deadline: { date_time: string; submission_place: string }; warnings: string[] }`
  - `ANALYSIS_SCHEMA` — JSON Schema (draft-07) for `Analysis`, all top-level keys required, `additionalProperties: false`.
  - `buildPrompt(t: Tender, docs: DocText[]): string`
  - `analyzeTender(t: Tender, docs: DocText[]): Promise<{ analysis: Analysis | null; error: string | null }>`

- [ ] **Step 1: Write failing tests** (pure, no SDK call):
  - `buildPrompt includes XML facts`: contains `fileNumber`, `amountWithoutVat`, `deadlineDate`, and the `awardingCriteria` text.
  - `buildPrompt includes full document text`: a DocText with 3 pages of 20,000 chars each → all 60,000 chars present (no truncation); pages delimited as `--- PCAP page 2 ---`.
  - `buildPrompt lists scanned pages`: DocText with `scannedPages: [4, 5]` and `path: "data/docs/X/PCAP-1.pdf"` → prompt contains that path and `4, 5` and asks to use the Read tool on them.
  - `buildPrompt notes failed docs`: DocText with `error: "not a pdf (text/html)"` → prompt mentions it so the agent adds a warning.
  - `ANALYSIS_SCHEMA required keys`: `required` deep-equals the 7 top-level keys.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Prompt instructions (English prompt, Spanish values): extract only what documents state; prefer XML for amounts/dates and add a warning on discrepancy; `what_they_ask` 3–4 lines; `scoring` must list every criterion including price, with the price formula copied verbatim; `abnormally_low_bid` quotes the PCAP clause or says "no consta"; missing data → warning. `analyzeTender` calls `query({ prompt, options })` with `outputFormat: { type: "json_schema", schema: ANALYSIS_SCHEMA }`, `settingSources: []`, `cwd` = project root, only the `Read` tool available (use `allowedTools: ["Read"]` plus the installed SDK's option for restricting the tool set — check its `Options` typings), `permissionMode` that never prompts, `env` = `process.env` without `ANTHROPIC_API_KEY`. Returns the `structured_output` of a `result` message with `subtype === "success" && !is_error`; otherwise `{ analysis: null, error }`. Catch all exceptions.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Smoke test** — script call on one real selected tender (after Task 7 data exists, or with a PCAP URL from the Task 1 fixture): `npx tsx -e "..."` prints an `Analysis` with non-empty `scoring`. Confirms subscription auth works.

---

### Task 6: Report

**Files:**
- Create: `src/report.ts`, `test/report.test.ts`

**Interfaces:**
- Consumes: `Tender`, `Analysis`, discarded list from `selectTenders`
- Produces:
  - `interface ResultRow { tender: Tender; publicationDate: string; topicReason: string; analysis: Analysis | null; warnings: string[] }`
  - `writeReport(date: string, rows: ResultRow[], discarded: { tender: Tender; reason: string }[], outDir?: string): Promise<{ json: string; md: string; csv: string }>` → `out/tenders-<date>.json`, `out/tenders-<date>.md`, `out/discarded-<date>.csv`.
  - `renderMarkdown(date: string, rows: ResultRow[]): string`, `renderCsv(discarded): string`

- [ ] **Step 1: Write failing tests**:
  - `renderMarkdown sections`: two rows (one `placsp`, one `minor`) → contains `## Licitaciones` before `## Contratos menores`; per tender: `fileNumber`, authority, linked title `[title](link)`, headers `Qué piden`, `Cuánto pagan`, `Baremo`, `Cierre`; scoring rendered as a table with header `| Criterio | Puntos | Cómo se calcula |`; `ANUL` status shown.
  - `renderMarkdown with failed analysis`: `analysis: null`, warnings `["analysis failed: timeout"]` → basic data present plus the warning, no throw.
  - `renderMarkdown escapes pipes`: criterion text `"a|b"` → rendered `a\|b`.
  - `renderCsv`: header `source,fileNumber,title,authority,amountWithoutVat,cpvs,reason,link`; fields with commas/quotes properly quoted; cpvs joined by `;`.
  - JSON: `writeReport` output parses back and `rows[0].analysis` keys equal `Analysis` keys.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Report headings in Spanish (deliverable is for a Spanish evaluator); JSON keys English. Header line: date, count of tenders, count of minor contracts, count discarded.
- [ ] **Step 4: Run** → PASS.

---

### Task 7: CLI wiring and full run

**Files:**
- Modify: `src/index.ts` (replace the example), delete `src/scraper.ts`
- Create: `README.md` (English: what it does, `npm start -- --date 2026-11-24 --max 70000`, subscription-mode note, outputs)

**Interfaces:**
- Consumes: everything above.
- Produces: `npm start -- --date YYYY-MM-DD --max N` (defaults `2026-11-24`, `70000`).

- [ ] **Step 1: Implement `main()`**: parse args with `node:util` `parseArgs`; `stopBefore` = date minus 1 day at `00:00:00`; `walkFeed` for the 3 sources in parallel; `dedupeLatest`; `selectTenders`; for selected, `fetchTenderDocs` then `analyzeTender` with concurrency 3 (small inline pool, no new dependency); cache analysis per tender in `data/analysis/<safe fileNumber>.json` (skip if it exists); `writeReport`; print counts and output paths.
- [ ] **Step 2: Run** `npm run typecheck && npm test` → all pass.
- [ ] **Step 3: Run** `npm start` → completes; prints N tenders, M minor contracts, K discarded; files exist in `out/`.
- [ ] **Step 4: Review false negatives**: open `out/discarded-2026-11-24.csv`, filter `reason = off-topic`, scan titles for IT tenders; for each miss add the term/CPV to `filter.ts` plus a test case in `test/filter.test.ts`, rerun `npm test` and `npm start` (feeds and analyses are cached).
- [ ] **Step 5: Review false positives**: read `out/tenders-2026-11-24.md`; for each non-IT tender add an exclusion + test; rerun.
- [ ] **Step 6: Spot-check 2 tenders** against their PCAP (open the PDF): price formula and deadline match.
