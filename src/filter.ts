import type { Tender } from "./types.js";

/** CPV prefixes for software development / programming / web / data services. */
const DEV_CPV_PREFIXES = ["7221", "7222", "7223", "7224", "7225", "7226", "72413", "7231", "7232"];

/** Title terms that on their own indicate web/software/AI scope (normalized, whole word). */
const STRONG_TERMS = [
  "software", "aplicacion", "aplicaciones", "app", "apps", "web", "portal", "sede electronica",
  "inteligencia artificial", "ia", "machine learning", "chatbot", "programacion",
  "sistema de informacion", "sistemas de informacion", "plataforma digital", "plataforma tecnologica",
];

/** Title terms that count only together with an IT CPV (72* or 48*). */
const WEAK_TERMS = ["desarrollo", "implantacion", "mantenimiento", "evolutivo", "plataforma", "datos", "digitalizacion"];

/** Out-of-scope categories; excluded unless a strong term or desarrollo/implantacion is present. */
const OUT_OF_SCOPE = [
  "licencia", "licencias", "suministro de equipos", "ordenadores", "ciberseguridad", "hosting",
  "alojamiento", "cloud", "microinformatica", "microinformatico",
];

export function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function findTerm(text: string, terms: string[]): string | null {
  for (const term of terms) {
    if (new RegExp(`(^|[^a-z0-9])${term}([^a-z0-9]|$)`).test(text)) return term;
  }
  return null;
}

/** Earliest DOC_CN issue date; else earliest non-PIN notice; else null. */
export function publicationDate(t: Tender): string | null {
  const earliest = (dates: string[]) => (dates.length ? [...dates].sort()[0]! : null);
  const cn = t.notices.filter((n) => n.type === "DOC_CN").map((n) => n.issueDate);
  if (cn.length) return earliest(cn);
  return earliest(t.notices.filter((n) => n.type !== "DOC_PIN").map((n) => n.issueDate));
}

export function topicMatch(t: Tender): { match: boolean; reason: string } {
  const title = normalize(t.title);
  const strong = findTerm(title, STRONG_TERMS);
  const devVerb = findTerm(title, ["desarrollo", "implantacion"]);

  const out = findTerm(title, OUT_OF_SCOPE);
  if (out && !strong && !devVerb) return { match: false, reason: `excluded: ${out}` };

  const devCpv = t.cpvs.find((c) => DEV_CPV_PREFIXES.some((p) => c.startsWith(p)));
  if (devCpv) return { match: true, reason: `cpv ${devCpv}` };
  if (strong) return { match: true, reason: `title: ${strong}` };

  const itCpv = t.cpvs.find((c) => c.startsWith("72") || c.startsWith("48"));
  const weak = findTerm(title, WEAK_TERMS);
  if (itCpv && weak) return { match: true, reason: `cpv ${itCpv} + title: ${weak}` };

  return { match: false, reason: "no IT cpv or term" };
}

export interface Discarded {
  tender: Tender;
  reason: string;
}

export function selectTenders(
  ts: Tender[],
  date: string,
  maxAmount: number,
): { selected: Tender[]; discarded: Discarded[] } {
  const selected: Tender[] = [];
  const discarded: Discarded[] = [];
  for (const t of ts) {
    const pub = publicationDate(t);
    if (pub === null) {
      if (t.source === "minor") discarded.push({ tender: t, reason: "no publication date" });
      continue;
    }
    if (pub !== date) continue;
    if (!topicMatch(t).match) discarded.push({ tender: t, reason: "off-topic" });
    else if (t.amountWithoutVat === null) discarded.push({ tender: t, reason: "amount missing" });
    else if (t.amountWithoutVat >= maxAmount) discarded.push({ tender: t, reason: "amount >= max" });
    else selected.push(t);
  }
  return { selected, discarded };
}
