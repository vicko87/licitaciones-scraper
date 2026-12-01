# IT Tenders Scraper

- **Visual explanation of the pipeline:** https://claude.ai/artifact/H6rJgtwtebBgLy2dXN8PLv
- **Result for 2026-11-24:** [out/tenders-2026-11-24.md](out/tenders-2026-11-24.md)

Lists every Spanish public tender published on a given date about **web development, software or AI** with a base budget below a threshold (default: 2026-11-24, < €70,000 without VAT), and extracts four blocks from its tender documents (PCAP/PPT):

- **What they ask for** — object and work, 3–4 lines
- **What they pay** — amount without/with VAT, duration, extensions, payment terms
- **Scoring** — `criterion | points | how it is calculated`, price formula, abnormally-low-bid rule
- **Deadline** — exact date/time and where bids are submitted

## How it works

1. Downloads the PLACSP open-data ATOM feeds (contracting profiles, aggregated regional platforms, minor contracts), walking `rel="next"` pages back to the day before the target date.
2. Parses CODICE entries and keeps the latest version of each tender.
3. Filters deterministically: publication date = earliest contract notice (`DOC_CN`), IT topic (CPV + title keywords), amount without VAT < max.
4. Downloads PCAP/PPT PDFs and extracts their text (`unpdf`); scanned pages are read visually by the agent.
5. Runs one Claude Agent SDK query per tender with a JSON Schema structured output.
6. Writes the report.

Design: `docs/superpowers/specs/2026-11-30-licitaciones-scraper-design.md`.

## Requirements

- Node 22+
- Claude Code installed and logged in. The Agent SDK runs in **subscription mode**: `ANTHROPIC_API_KEY` is removed from the agent's environment so it uses your local Claude Code login. This is meant for personal use only.

## Usage

```bash
npm install
cp .env.example .env   # optional: TARGET_DATE, MAX_AMOUNT, CONCURRENCY, CLAUDE_MODEL
npm start -- --date 2026-11-24 --max 70000 --concurrency 3
```

CLI flags override `.env` values.

## Monthly archives (recommended)

On weekdays each live feed page covers only ~1.5 h, so walking back several days takes dozens of 10–15 MB pages. PLACSP also publishes each month as a ZIP of the same ATOM files. If `data/zip/<source>/` exists, the loader reads the archive files dated from the day before the target date on (plus the undated base file), then walks the live feed only back to the archive's newest entry.

```bash
npx tsx scripts/download-zip.ts "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3_202611.zip" data/zip/placsp-202611.zip
npx tsx scripts/download-zip.ts "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores_202611.zip" data/zip/aggregated-202611.zip
npx tsx scripts/download-zip.ts "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1143/contratosMenoresPerfilesContratantes_202611.zip" data/zip/minor-202611.zip
for s in placsp aggregated minor; do mkdir -p data/zip/$s && unzip -oq data/zip/$s-202611.zip -d data/zip/$s; done
```

Replace `202611` with the target date's `YYYYMM`. Without `data/zip/<source>/` the loader falls back to the live walk. A stale archive is still correct (the live walk fills the gap) but slower. To preview the selection without running the agent: `npx tsx scripts/preview.ts 2026-11-24`.

## Outputs

| File | Content |
|---|---|
| `out/tenders-<date>.md` | Human-readable report (Spanish): tenders, then minor contracts |
| `out/tenders-<date>.json` | Same data as JSON (English keys) |
| `out/discarded-<date>.csv` | Tenders published that day that did not pass the filter, with the reason; for manual review |

Caches (safe to delete): `data/raw/` (feed pages), `data/docs/` (PDFs), `data/analysis/` (agent results).

## Development

```bash
npm test          # node:test suite
npm run typecheck
```
