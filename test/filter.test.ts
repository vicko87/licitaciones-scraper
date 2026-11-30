import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationDate, topicMatch, selectTenders } from "../src/filter.js";
import type { Tender } from "../src/types.js";

let seq = 0;
function makeTender(o: Partial<Tender> = {}): Tender {
  seq++;
  return {
    id: `id-${seq}`, source: "placsp", updated: "2026-11-25T10:00:00.000+01:00",
    fileNumber: `EXP-${seq}`, status: "PUB", authority: "Ayuntamiento", title: "Desarrollo de software",
    link: "https://x", amountWithoutVat: 50000, amountWithVat: 60500, estimatedValue: null,
    cpvs: [], duration: null, extensions: null, awardingCriteria: null,
    deadlineDate: null, deadlineTime: null,
    notices: [{ type: "DOC_CN", issueDate: "2026-11-24" }], docs: [],
    ...o,
  };
}
const N = (type: string, issueDate: string) => ({ type, issueDate });

test("publicationDate prefers earliest DOC_CN", () => {
  const t = makeTender({ notices: [N("DOC_CD", "2026-11-29"), N("DOC_CN", "2026-11-25"), N("DOC_CN", "2026-11-24")] });
  assert.equal(publicationDate(t), "2026-11-24");
});

test("publicationDate ignores DOC_PIN", () => {
  const t = makeTender({ source: "aggregated", notices: [N("DOC_PIN", "2026-11-01"), N("DOC_CD", "2026-11-24")] });
  assert.equal(publicationDate(t), "2026-11-24");
});

test("publicationDate null without notices", () => {
  assert.equal(publicationDate(makeTender({ notices: [] })), null);
});

for (const [title, cpvs] of [
  ["Desarrollo de una aplicación móvil", []],
  ["Plataforma de IA para atención ciudadana", []],
  ["Mantenimiento evolutivo del portal web", []],
  ["Servicio de chatbot", []],
  ["Servicios varios", ["72212000"]],
  ["Implantación de plataforma", ["72000000"]],
  ["Adquisición de licencias Microsoft", ["48000000"]],
  ["Contratación de las licencias de software de servidor para el backup", ["30200000", "48000000"]],
  ["Contrato mixto de suministro en modalidad SAAS de la aplicación de gestión de recursos humanos", ["48450000"]],
  ["Mantenimiento de suscripciones Microsoft Office 365", ["72513000"]],
  ["Suscripción de licencias Microsoft", ["30230000"]],
  ["Contracte de subministrament consistent en la subscripció de llicencies del programari BIMcollab", ["48000000"]],
  ["Subscripció del programa de control estadístic Celus", ["48610000"]],
  ["Servicios de integración del PACS del Hospital con el VNA corporativo", ["72000000"]],
  ["Servicio de mejora de gestión de proyectos en Clarity PPM", ["72600000"]],
  ["Gestión de datos aplicativo SILOE 2025", []],
  ["Suministro de 25 licencias de usuario adicionales de RedTrust", []],
] as [string, string[]][]) {
  test(`topicMatch true: ${title} ${cpvs.join(",")}`, () => {
    assert.equal(topicMatch(makeTender({ title, cpvs })).match, true);
  });
}

for (const [title, cpvs] of [
  ["Suministro de material de guía y medios audiovisuales", ["39000000"]],
  ["Obras de mejora en el museo", ["45000000"]],
  ["Servicio de ciberseguridad", ["72000000"]],
  ["Diseño gráfico de la programación navideña 2026", ["79341000"]],
  ["Representación de seis espectáculos artísticos recogidos en la programación", ["92312130"]],
  ["Suministro De Monitores Con Cámara Web Integrada Para El Ministerio De Cultura", ["30231000"]],
  ["Contratación de servicios de pentesting sobre sistemas, aplicaciones, servicios web", ["72000000"]],
  ["Suministro de ampliación almacenamiento informático para el Servicio de Salud Mental (software)", ["30200000"]],
  ["Subministrament d´equipament informàtic i llicència d´Autocad LT.", ["30200000", "72268000", "48000000"]],
  ["Composición de la edición digital del original Enseñia: Inteligencia Artificial Generativa", ["79970000"]],
  ["Suscripción a la Revista de Contabilidad y Tributación, acceso a la aplicación", []],
  ["Servicio de formación en el manejo de equipos de diagnosis, software de mantenimiento", []],
  ["Curso Brocade Sannav Management Portal.", []],
  ["El suministro de dos estaciones de trabajo orientadas al desarrollo de inteligencia artificial", []],
  ["Difundir y dar a conocer las ayudas, Consejería de Transformación Digital e Inteligencia Artificial", []],
  ["Arrendamiento de sensores para monitoreo medioambiental con software", []],
  ["2026/043208 Consultoría Protección de datos", ["72000000"]],
  ["Contrato menor Servicios de Edición Material Promocional 2802", ["72413000"]],
  ["Servicios de digitalización de materiales audiovisuales", ["72000000"]],
  ["Servicio de Protección radiológica y garantía de calidad", ["72225000"]],
  ["Londres - Linea Internet Fibra y Firewall Protección de Red", ["72411000", "48732000"]],
  ["Licencia de uso común especial de la caseta municipal para fiesta de nochevieja 2026", []],
] as [string, string[]][]) {
  test(`topicMatch false: ${title}`, () => {
    assert.equal(topicMatch(makeTender({ title, cpvs })).match, false);
  });
}

test("topicMatch: 'procedimiento negociado sin publicidad' does not exclude", () => {
  const t = makeTender({
    title: "Servicio de soporte y mantenimiento de la plataforma EDITRAN, mediante procedimiento negociado sin publicidad",
    cpvs: ["72267100"],
  });
  assert.equal(topicMatch(t).match, true);
});

test("topicMatch: development of a training web platform is in scope", () => {
  const t = makeTender({ title: "Desarrollo de plataforma web de formación", cpvs: ["72212000"] });
  assert.equal(topicMatch(t).match, true);
});

test("topicMatch: IA word boundary without exclude terms", () => {
  assert.equal(topicMatch(makeTender({ title: "Suministro de materias primas para la media maratón" })).match, false);
});

test("publicationDate: main feed requires DOC_CN", () => {
  const t = makeTender({ source: "placsp", notices: [N("DOC_CAN_ADJ", "2026-11-24")] });
  assert.equal(publicationDate(t), null);
});

test("publicationDate: aggregated feed falls back to other notices", () => {
  const t = makeTender({ source: "aggregated", notices: [N("DOC_CAN_ADJ", "2026-11-24")] });
  assert.equal(publicationDate(t), "2026-11-24");
});

test("selectTenders off-topic reason carries the rule", () => {
  const t = makeTender({ title: "Obras de mejora en el museo", cpvs: ["45000000"] });
  const { discarded } = selectTenders([t], "2026-11-24", 70000);
  assert.equal(discarded[0]?.reason, "off-topic (no IT cpv or term)");
});

test("selectTenders amount boundaries", () => {
  const a = makeTender({ amountWithoutVat: 69999.99 });
  const b = makeTender({ amountWithoutVat: 70000 });
  const c = makeTender({ amountWithoutVat: null });
  const { selected, discarded } = selectTenders([a, b, c], "2026-11-24", 70000);
  assert.deepEqual(selected.map((t) => t.id), [a.id]);
  assert.equal(discarded.find((d) => d.tender.id === b.id)?.reason, "amount >= max");
  assert.equal(discarded.find((d) => d.tender.id === c.id)?.reason, "amount missing");
});

test("selectTenders ignores other dates", () => {
  const t = makeTender({ notices: [N("DOC_CN", "2026-11-25")] });
  const { selected, discarded } = selectTenders([t], "2026-11-24", 70000);
  assert.equal(selected.length + discarded.length, 0);
});

test("selectTenders undatable minor contract goes to discarded", () => {
  const t = makeTender({ source: "minor", notices: [] });
  const { discarded } = selectTenders([t], "2026-11-24", 70000);
  assert.equal(discarded[0]?.reason, "no publication date");
});
