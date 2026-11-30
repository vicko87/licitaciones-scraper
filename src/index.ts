import { load } from "./scraper.js";

async function main() {
  const url = process.argv[2] ?? "https://example.com";
  const $ = await load(url);

  const title = $("title").text().trim();
  const links = $("a[href]")
    .map((_, el) => $(el).attr("href"))
    .get();

  console.log({ url, title, links });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
