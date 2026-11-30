import type { Tender } from "./types.js";

/**
 * IT services CPV (72*) count on their own, except these prefixes, which are
 * quality assurance (often misused), internet access, networks and audit.
 */
const NON_SOFTWARE_72_PREFIXES = ["72225", "7241", "727", "728"];

/** Title terms that on their own indicate web/software/AI scope (normalized, whole word; regex allowed). */
const STRONG_TERMS = [
  "software", "programari", "aplicacion", "aplicaciones", "aplicatiu", "aplicativo", "app", "apps", "web",
  "portal", "sede electronica", "inteligencia artificial", "intel·ligencia artificial", "ia", "machine learning",
  "chatbot", "saas", "programa informatico", "sistema de informacion", "sistemas de informacion",
  "plataforma digital", "plataforma tecnologica", "licencias? de (software|usuario)",
];

/** Title terms that count only together with a software/IT CPV (48*, 302*). */
const WEAK_TERMS = [
  "desarrollo", "implantacion", "mantenimiento", "evolutivo", "plataforma", "datos", "programa",
  "licencia", "licencias", "llicencia", "llicencies", "suscripcion", "suscripciones", "subscripcio",
];

/** Hardware: always excluded. */
const HARDWARE = [
  "suministro de equipos", "equipos informaticos", "ordenadores", "portatiles", "monitores", "camara",
  "almacenamiento", "equipamiento", "equipament", "estaciones de trabajo", "sensores",
];

/**
 * Non-IT uses of IT words (training, advertising, culture, legal). Excluded unless the title
 * says desarrollo/implantacion and the tender is clearly software (CPV 72* or a strong term).
 */
const NON_IT_CONTEXT = [
  "formacion", "curso", "cursos", "charlas", "talleres", "revista", "revistas", "difundir", "difusion",
  "campana de publicidad", "publicidad institucional", "servicios de publicidad", "campana",
  "proteccion de datos", "promocional", "audiovisuales", "edicion digital", "espectaculo", "espectaculos",
  "programacion navidena", "representacion", "representaciones", "proteccion radiologica",
];

/** Out-of-scope IT categories: excluded unless the title also says desarrollo/implantacion. */
const OUT_OF_SCOPE = [
  "ciberseguridad", "pentesting", "firewall", "hosting", "alojamiento", "microinformatica", "microinformatico",
];

export function normalize(s: string): string {
  // Apostrophes/acute marks used as apostrophes (Catalan "d´equipament") become word breaks.
  return s.replace(/[´'’`]/g, " ").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function findTerm(text: string, terms: string[]): string | null {
  for (const term of terms) {
    if (new RegExp(`(^|[^a-z0-9])${term}([^a-z0-9]|$)`).test(text)) return term;
  }
  return null;
}

/**
 * Earliest DOC_CN issue date. Only aggregated-platform entries and minor contracts, which may
 * lack DOC_CN, fall back to the earliest non-PIN notice; main-feed entries without DOC_CN are
 * awards/extensions, not calls for tenders.
 */
export function publicationDate(t: Tender): string | null {
  const earliest = (dates: string[]) => (dates.length ? [...dates].sort()[0]! : null);
  const cn = t.notices.filter((n) => n.type === "DOC_CN").map((n) => n.issueDate);
  if (cn.length) return earliest(cn);
  if (t.source === "placsp") return null;
  return earliest(t.notices.filter((n) => n.type !== "DOC_PIN").map((n) => n.issueDate));
}

export function topicMatch(t: Tender): { match: boolean; reason: string } {
  // "procedimiento negociado sin publicidad" is procedure wording, not an advertising service.
  const title = normalize(t.title).replace(/sin publicidad/g, " ");
  const strong = findTerm(title, STRONG_TERMS);
  const devVerb = findTerm(title, ["desarrollo", "implantacion"]);

  const cpv72 = t.cpvs.find((c) => c.startsWith("72") && !NON_SOFTWARE_72_PREFIXES.some((p) => c.startsWith(p)));

  const hard = findTerm(title, HARDWARE);
  if (hard) return { match: false, reason: `excluded: ${hard}` };
  const nonIt = findTerm(title, NON_IT_CONTEXT);
  if (nonIt && !(devVerb && (cpv72 || strong))) return { match: false, reason: `excluded: ${nonIt}` };
  const out = findTerm(title, OUT_OF_SCOPE);
  if (out && !devVerb) return { match: false, reason: `excluded: ${out}` };

  if (cpv72) return { match: true, reason: `cpv ${cpv72}` };
  if (strong) return { match: true, reason: `title: ${strong}` };

  const itCpv = t.cpvs.find((c) => c.startsWith("48") || c.startsWith("302"));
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
    const topic = topicMatch(t);
    if (!topic.match) discarded.push({ tender: t, reason: `off-topic (${topic.reason})` });
    else if (t.amountWithoutVat === null) discarded.push({ tender: t, reason: "amount missing" });
    else if (t.amountWithoutVat >= maxAmount) discarded.push({ tender: t, reason: "amount >= max" });
    else selected.push(t);
  }
  return { selected, discarded };
}
