// Dev helper: preview the selection from extracted monthly archives without running the agent.
import { loadArchive } from "../src/feeds.js";
import { dedupeLatest } from "../src/codice.js";
import { selectTenders, topicMatch } from "../src/filter.js";

const date = process.argv[2] ?? "2026-11-24";
const sources = ["placsp", "aggregated", "minor"] as const;
const all = sources.flatMap((s) => loadArchive("data/zip/" + s, s, "20261123"));
const a = dedupeLatest(all);
const r = selectTenders(a, date, 70000);
console.log("tenders", a.length, "selected", r.selected.length, "discarded", r.discarded.length);
for (const t of r.selected) {
  console.log(" +", t.source.padEnd(10), t.amountWithoutVat, "|", topicMatch(t).reason, "|", t.title.slice(0, 110));
}
console.log("--- off-topic with IT-ish CPV or IT words:");
for (const d of r.discarded.filter((x) => x.reason === "off-topic")) {
  const t = d.tender;
  const itCpv = t.cpvs.some((c) => /^(48|72|302|324)/.test(c));
  const itWord = /inform|digital|tecnolog|electr[oó]nic|datos|telem|online|virtual|program/i.test(t.title);
  if (itCpv || itWord) {
    console.log(" -", t.source.padEnd(10), t.amountWithoutVat, "|", t.cpvs.slice(0, 3).join(","), "|", topicMatch(t).reason, "|", t.title.slice(0, 110));
  }
}
const byReason: Record<string, number> = {};
for (const d of r.discarded) byReason[d.reason] = (byReason[d.reason] ?? 0) + 1;
console.log(byReason);
