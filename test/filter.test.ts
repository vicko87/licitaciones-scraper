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
  const t = makeTender({ notices: [N("DOC_PIN", "2026-11-01"), N("DOC_CD", "2026-11-24")] });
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
] as [string, string[]][]) {
  test(`topicMatch true: ${title} ${cpvs.join(",")}`, () => {
    assert.equal(topicMatch(makeTender({ title, cpvs })).match, true);
  });
}

for (const [title, cpvs] of [
  ["Suministro de material de guía y medios audiovisuales", ["39000000"]],
  ["Obras de mejora en el museo", ["45000000"]],
  ["Adquisición de licencias Microsoft", ["48000000"]],
  ["Servicio de ciberseguridad", ["72000000"]],
] as [string, string[]][]) {
  test(`topicMatch false: ${title}`, () => {
    assert.equal(topicMatch(makeTender({ title, cpvs })).match, false);
  });
}

test("selectTenders amount boundaries", () => {
  const a = makeTender({ amountWithoutVat: 69999.99 });
  const b = makeTender({ amountWithoutVat: 70000 });
  const c = makeTender({ amountWithoutVat: null });
  const { selected, discarded } = selectTenders([a, b, c], "2026-11-24", 70000);
  assert.deepEqual(selected.map((t) => t.id), [a.id]);
  assert.equal(discarded.find((d) => d.tender.id === b.id)?.reason, "amount >= max");
  assert.equal(discarded.find((d) => d.tender.id === c.id)?.reason, "amount missing");
});

test("selectTenders marks off-topic", () => {
  const t = makeTender({ title: "Obras de mejora en el museo", cpvs: ["45000000"] });
  const { discarded } = selectTenders([t], "2026-11-24", 70000);
  assert.equal(discarded[0]?.reason, "off-topic");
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
