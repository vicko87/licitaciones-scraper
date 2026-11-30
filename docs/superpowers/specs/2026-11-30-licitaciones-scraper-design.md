# IT Tenders Scraper (2026-11-24) — Design

## Intent

Technical challenge (30–45 min, including build time): retrieve **all** public tenders published in Spain on **24 November 2026** related to **web development, software or artificial intelligence**, with an **amount below €70,000**, and for each one extract four blocks of information from the tender documents (PCAP = administrative clauses, PPT = technical specifications). The result is checked against the real list for that day, so what matters most is **completeness and precision of the set** (miss none, add no noise) and correctness of the data taken from the documents.

## Goals

1. A complete, reproducible list of matching tenders, built from public sources.
2. Per tender, basic data: file number (expediente), contracting authority, title, direct link.
3. Per tender, four blocks extracted from the documents:
   - **What they ask for**: object and work, 3–4 lines.
   - **What they pay**: amount without and with VAT, duration, extensions, payment terms.
   - **Scoring**: table `criterion | points | how it is calculated`, including the price formula and the abnormally-low-bid (baja temeraria) criterion.
   - **Deadline**: exact submission date and time, and where to submit.
4. Human-readable output (Markdown) + JSON with the same data. Output prose may be in Spanish (source documents are Spanish); JSON keys and documentation are in English.

## Non-goals

- Not a product: no UI, no database, no scheduling.
- No other dates beyond accepting the date as a parameter.
- No scraping of the Plataforma's web search UI (JSF, fragile); open data only.

## Anti-goals (failure even if it "works")

- Tender selection decided by an LLM in a non-reproducible way.
- Inventing scoring or amount data not present in the documents: if missing, flag it as "not found in documents".
- Silently truncating long documents.

## Constraints

- Existing Node 22 + TypeScript project in this directory (ESM, `tsx`, `cheerio` installed).
- LLM: **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) in **subscription mode**: with no `ANTHROPIC_API_KEY`, the SDK uses the local Claude Code login. Personal use for this challenge only (Anthropic does not allow offering claude.ai login in third-party products).
- HTTP via Node `fetch` (Git Bash `curl` fails on the Plataforma's TLS chain; Node works).

## Data sources (verified 2026-11-30)

ATOM open-data feeds from the Plataforma de Contratación del Sector Público (PLACSP), CODICE format:

| Feed | URL | Notes |
|---|---|---|
| PLACSP contracting profiles | `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom` | ~300 entries/page (~10 MB), ~2 days per page |
| Aggregated regional platforms | `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores.atom` | ~120 entries/page |
| Minor contracts | `https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1143/contratosMenoresPerfilesContratantes.atom` | Separate output section |

Pagination: each page has `<link rel="next" href="...Completo3_YYYYMMDD_HHMMSS.atom">`. Entries are ordered by `<updated>` (last modification), **not** by publication date; a tender published on 24/11 may reappear later with updates. So we walk back until `<updated>` is earlier than 23/11 00:00 and dedupe by `<id>`, keeping the most recent version.

Relevant CODICE fields per entry (`cac-place-ext:ContractFolderStatus`):

- File number: `cbc:ContractFolderID`
- Status: `cbc-place-ext:ContractFolderStatusCode` (PUB, EV, ADJ, RES, PRE, ANUL…)
- Contracting authority: `cac-place-ext:LocatedContractingParty/cac:Party/cac:PartyName/cbc:Name`
- Title: `cac:ProcurementProject/cbc:Name`
- Link: the entry's `<link href>` (deeplink to tender detail)
- Amounts: `cac:BudgetAmount/cbc:TaxExclusiveAmount` (no VAT), `cbc:TotalAmount` (with VAT), `cbc:EstimatedOverallContractAmount` (estimated value)
- CPV: `cac:RequiredCommodityClassification/cbc:ItemClassificationCode` (repeatable; also inside lots `cac:ProcurementProjectLot`)
- Duration: `cac:PlannedPeriod/cbc:DurationMeasure`; extensions: `cac:ContractExtension`
- Criteria (sometimes): `cac:AwardingTerms/cac:AwardingCriteria`
- Deadline: `cac:TenderingProcess/cac:TenderSubmissionDeadlinePeriod/cbc:EndDate` + `cbc:EndTime`
- Documents: `cac:LegalDocumentReference` (PCAP) and `cac:TechnicalDocumentReference` (PPT); URI at `cac:Attachment/cac:ExternalReference/cbc:URI`
- **Publication date**: `cac-place-ext:ValidNoticeInfo` with `cbc-place-ext:NoticeTypeCode = DOC_CN` (contract notice) → `cbc:IssueDate`

## Approaches considered

- **A) Deterministic code for selection + agent only for reading documents** — *chosen*. Code downloads feeds, filters by date/CPV/keywords/amount and downloads documents; the Agent SDK only writes the 4 blocks using structured output. The list is reproducible and auditable, which is what gets evaluated.
- **B) Agent does everything** (searches with WebFetch, reads documents). Less code, but coverage is neither exhaustive nor verifiable. Rejected.
- (LLM variant) Claude API with key vs. Agent SDK on subscription: Agent SDK on subscription chosen.

## Design

### Pipeline

```
1. fetch-feeds   → download ATOM pages (3 feeds) backwards until < 23/11, cached in data/raw/
2. parse         → CODICE entries → Tender objects (dedupe by id, latest version)
3. filter        → publication date == 2026-11-24 AND IT topic AND amount < 70,000
4. fetch-docs    → download PCAP/PPT of selected tenders → data/docs/<id>/
5. extract-text  → per-page text with unpdf; pages with no text flagged as scanned
6. analyze       → one Agent SDK query() per tender, outputFormat JSON Schema (4 blocks)
7. report        → out/tenders-2026-11-24.json + out/tenders-2026-11-24.md + out/discarded-2026-11-24.csv
```

Each step writes to disk; cache = "if the file exists, don't download it again".

### Topic filter

A tender is in if **any** of:
- (a) a development/programming/web/data CPV: prefixes `7221`–`7226`, `72212`, `72413`, `7231`–`7232`;
- (b) the title (lowercased, accents stripped) contains a strong term: `software`, `aplicacion`, `app`, `web`, `portal`, `sede electronica`, `inteligencia artificial`, `ia` (whole word), `machine learning`, `chatbot`, `programacion`, `sistema de informacion`, `plataforma digital`, `plataforma tecnologica`;
- (c) a CPV starting with `72` or `48` plus a weak term: `desarrollo`, `implantacion`, `mantenimiento`, `evolutivo`, `plataforma`, `datos`, `digitalizacion`.

Excluded when it only matches through out-of-scope categories (pure licence purchase, equipment supply, cybersecurity, hosting/cloud, desktop support) and the title does not mention software development/implementation.

All tenders published on the target date that fail the filter go to the discarded CSV (id, title, CPVs, amount, reason) for quick manual review of false negatives.

### Amount

`TaxExclusiveAmount` (base budget without VAT) of the **whole file** `< 70,000 €`. Lots are not split: one tender = one row.

### "Published on 24/11"

The **earliest** `DOC_CN` `IssueDate` equals the target date. Later corrections, prior information notices (`DOC_PIN`) and `<updated>` are ignored. Tenders cancelled after the 24th (`ANUL`) are **included**, flagged with their status. Aggregated-platform entries without `DOC_CN`: use the earliest `ValidNoticeInfo` of any type. Minor contracts: same; if none, they cannot be dated and go to the discarded CSV.

### Reading documents

- Text with `unpdf`, per page. A page with < 50 characters is considered scanned.
- The agent receives: structured data from the XML (amounts, dates, criteria if any) + the text of PCAP and PPT. If there are scanned pages, it gets the PDF path and the `Read` tool to read those pages visually (replaces classic OCR).
- Agent tools limited to `Read` (no Bash, no web).
- `outputFormat: { type: "json_schema", schema }`:

```jsonc
{
  "what_they_ask": "string (3-4 lines)",
  "payment": {
    "amount_without_vat": "number|null", "amount_with_vat": "number|null",
    "duration": "string", "extensions": "string", "payment_terms": "string"
  },
  "scoring": [{ "criterion": "string", "points": "string", "how_calculated": "string" }],
  "price_formula": "string",
  "abnormally_low_bid": "string",
  "deadline": { "date_time": "string", "submission_place": "string" },
  "warnings": ["string"]   // e.g. "scoring not found in documents", "scanned pages read visually"
}
```

- Prompt: extract only what the documents say; if a field is missing, say so in `warnings` instead of inventing; prefer XML data for amounts and dates and flag discrepancies with the documents. Field values in Spanish.
- Concurrency: 3 tenders in parallel.

### Minor contracts

Separate section in the report. Basic data (file number, authority, title, link, amount). The four blocks only if the minor contract publishes documents.

### File layout

```
src/
  index.ts      # CLI: --date 2026-11-24 --max 70000
  feeds.ts      # feed download and pagination
  codice.ts     # CODICE entry parsing (cheerio in XML mode)
  filter.ts     # date, topic, amount
  docs.ts       # document download + text extraction (unpdf)
  analyze.ts    # Agent SDK, schema, prompt
  report.ts     # JSON + Markdown + CSV
data/  (cache, gitignored)
out/   (results)
```

New dependencies: `@anthropic-ai/claude-agent-sdk`, `unpdf`.

## Decisions

**By the user:**
- Topic scope: web development, software and artificial intelligence "and everything related".
- Amount: base budget without VAT of the whole file < €70,000; lots not split.
- Minor contracts: included, in a separate section.
- JSON and documentation in English.

**By the designer (reviewable):**
- Scope interpretation: includes custom development, websites/portals/e-government sites, apps, AI/ML/chatbots, information systems, **software maintenance and evolution**, data/analytics with development. Excludes pure licence purchases, hardware, cybersecurity, hosting/cloud and desktop support unless the title mentions software development/implementation.
- "Published on" rules as described above.
- Sources: PLACSP + aggregated platforms + minor contracts; no BOE/TED or direct regional platforms (PLACSP is the official aggregator).
- Time: build-time counts toward the 30–45 min → minimal implementation; no `--step` flag; file-exists cache. The discarded CSV and visual reading of scanned pages are kept.

## Left to the implementer

- XML parsing details, internal names, logging.
- Fine-tuning the keyword list after seeing the day's real candidates.
