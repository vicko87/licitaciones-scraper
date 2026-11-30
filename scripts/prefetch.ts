import { walkFeed } from "../src/feeds.js";
for (const s of ["placsp", "aggregated", "minor"] as const) {
  const t = await walkFeed(s, "2026-11-23T00:00:00");
  console.log(s, "total", t.length);
}
