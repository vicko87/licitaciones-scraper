// One-off: rename caches keyed by fileNumber (pre-review) to cacheKey(t) using the last run's JSON.
// Only renames when the fileNumber is unique among that run's rows, so no data is misattributed.
import { existsSync, readFileSync, renameSync } from "node:fs";
import { cacheKey, safeName } from "../src/docs.js";
import type { Tender } from "../src/types.js";

const report = JSON.parse(readFileSync("out/tenders-2026-11-24.json", "utf8")) as { rows: { tender: Tender }[] };
const counts = new Map<string, number>();
for (const { tender } of report.rows) counts.set(tender.fileNumber, (counts.get(tender.fileNumber) ?? 0) + 1);
let moved = 0;
for (const { tender } of report.rows) {
  if (counts.get(tender.fileNumber) !== 1) continue;
  const oldName = safeName(tender.fileNumber || tender.id);
  for (const [from, to] of [
    [`data/analysis/${oldName}.json`, `data/analysis/${cacheKey(tender)}.json`],
    [`data/docs/${oldName}`, `data/docs/${cacheKey(tender)}`],
  ] as const) {
    if (existsSync(from) && !existsSync(to)) {
      renameSync(from, to);
      moved++;
    }
  }
}
console.log(`renamed ${moved} cache entries`);
