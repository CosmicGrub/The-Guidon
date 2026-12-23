/**
 * Writes the study content the native iPhone app bundles, straight from the
 * same assembled bank every other GUIDON build uses
 * (guidon-app/tools/assemble-bank.mjs). The output is generated, never
 * committed and never edited by hand, so the native app cannot drift from the
 * web app's content.
 *
 *   node guidon-ios/tools/export-content.mjs
 *
 * It only reads guidon-app/. Shapes the web app tolerates in several forms
 * (tier as a string or a list, a lesson check as text or an object) are
 * settled here so the Swift models stay simple; anything unexpected throws.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { assembleBank } from "../../guidon-app/tools/assemble-bank.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(ROOT, "GuidonNative", "Resources", "Generated", "content.json");

const ALL_TIERS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9"];

/** null = applies to everyone. Mirrors util.expandTierTokens() for "E1-E4". */
function tiers(value) {
  if (value == null || value === "all") return null;
  const out = [];
  for (const t of Array.isArray(value) ? value : [value]) {
    if (t === "all") return null;
    const m = /^([A-Za-z]+)(\d+)-([A-Za-z]*)(\d+)$/.exec(t);
    if (m) { for (let i = +m[2]; i <= +m[4]; i++) out.push(m[1] + i); }
    else out.push(t);
  }
  const unknown = out.filter((t) => !ALL_TIERS.includes(t));
  if (unknown.length) throw new Error("export-content: unknown tier " + unknown.join(", "));
  return out;
}

const text = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const list = (v) => (Array.isArray(v) && v.length ? v : undefined);

function sources(value) {
  return (Array.isArray(value) ? value : []).filter((s) => s && typeof s === "object" && s.pub)
    .map((s) => ({ pub: s.pub, edition: text(s.edition), para: text(s.para), quoteKind: text(s.quoteKind) }));
}

const line = (d) => ({ speaker: String(d.speaker || ""), role: text(d.role), line: String(d.line || ""), tone: text(d.tone) });
const lines = (v) => list((Array.isArray(v) ? v : []).filter((d) => d && typeof d === "object").map(line));

const { data } = assembleBank();

const cards = data.board.questions.map((q) => ({
  id: q.id, category: q.category, question: q.q, answer: q.a,
  boardAnswer: text(q.boardAnswer), acceptableAnswer: text(q.acceptableAnswer), concept: text(q.concept),
  keyPoints: list(q.keyPoints), difficulty: q.difficulty, pillar: text(q.pillar),
  tiers: tiers(q.tier), mos: list(q.mos), sources: sources(q.source),
}));

const scenarios = data.scenarios.scenarios.map((s) => {
  const nodes = {};
  for (const [id, n] of Object.entries(s.nodes)) {
    nodes[id] = {
      beat: text(n.beat), prompt: text(n.prompt) || text(n.body), narration: list(n.narration),
      dialogue: lines(n.dialogue), end: n.end === true ? true : undefined, outcome: text(n.outcome), next: text(n.next),
      choices: list((n.choices || []).map((c) => ({
        text: c.text, say: text(c.say), reply: lines(c.reply),
        // The web engine follows goto, then an `outcome` that names a node.
        target: text(c.goto) || (c.outcome && s.nodes[c.outcome] ? c.outcome : undefined),
        score: c.score, feedback: text(c.feedback), flag: text(c.flag), set: c.set,
        tradeoff: text(c.tradeoff), correct: c.correct,
        condition: c.showIf != null ? c.showIf : c.requires,
      }))),
    };
  }
  return {
    id: s.id, title: s.title, summary: text(s.summary), scene: text(s.scene), difficulty: s.difficulty,
    estMinutes: s.estMinutes, learningObjective: text(s.learningObjective), pillar: text(s.pillar),
    tiers: tiers(s.tier), mos: list(s.mos), competency: list(s.competency), sources: sources(s.doctrine),
    isTraining: s.defaultMode === "training", start: s.start, nodes,
  };
});

const doctrine = data.doctrine.entries.map((d) => ({
  id: d.id, topic: d.topic, title: d.title, body: d.body, keyPoints: list(d.keyPoints),
  confidence: d.confidence, tiers: tiers(d.tier), sources: sources(d.source),
}));

const courses = data.curriculum.courses.map((c) => ({
  id: c.id, title: c.title, summary: c.summary,
  lessons: c.lessons.map((l) => {
    const check = typeof l.check === "string" ? undefined : l.check;
    return {
      id: l.id, title: l.title, estMinutes: l.estMin, body: text(l.body), keyPoints: list(l.keyPoints),
      depths: { plain: text(l.tiers.layman), basic: text(l.tiers.beginner), working: text(l.tiers.intermediate), byTheBook: text(l.tiers.professional) },
      check: check && check.q && check.a ? { question: check.q, answer: check.a } : undefined,
      quiz: l.knowledgeCheck ? {
        question: l.knowledgeCheck.question, options: l.knowledgeCheck.options,
        correct: l.knowledgeCheck.correct, explanation: text(l.knowledgeCheck.explanation),
      } : undefined,
      sources: sources(l.source),
    };
  }),
}));

const content = {
  schema: 1,
  webVersion: JSON.parse(readFileSync(path.join(ROOT, "..", "guidon-app", "package.json"), "utf8")).version,
  cards, scenarios, doctrine, courses,
  terms: data.acronyms.terms.map((t) => ({ term: t.a, definition: t.d })),
  creeds: data.creeds.map((c) => ({
    id: c.id, title: c.officialTitle, kind: c.kind, group: c.group, motto: text(c.motto),
    fullText: c.fullText, history: text(c.history), coreTenets: list(c.coreTenets), sources: sources(c.source),
  })),
  mosDecks: (data.mosDecks || []).map((d) => ({ code: d.code, label: d.label })),
};

for (const key of ["cards", "scenarios", "doctrine", "courses", "terms", "creeds"]) {
  const ids = content[key].map((x) => x.id).filter(Boolean);
  if (!content[key].length) throw new Error("export-content: no " + key);
  if (new Set(ids).size !== ids.length) throw new Error("export-content: duplicate id in " + key);
}
for (const s of scenarios) {
  if (!s.nodes[s.start]) throw new Error("export-content: " + s.id + " starts at a missing node");
}

content.fingerprint = createHash("sha256").update(JSON.stringify(content)).digest("hex").slice(0, 12);
const json = JSON.stringify(content);
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, json);
console.log(`content.json ${(json.length / 1e6).toFixed(2)} MB, ${content.fingerprint}: ` +
  ["cards", "scenarios", "doctrine", "courses", "terms", "creeds"].map((k) => content[k].length + " " + k).join(", "));
