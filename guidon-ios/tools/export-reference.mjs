/**
 * Writes everything outside the study bank that the native iPhone app bundles:
 * forms, counseling, fitness, promotion points, career, money, transition and
 * the publication library. Like export-content.mjs it only reads guidon-app/,
 * its output is generated and never committed, and it throws on a shape it does
 * not know instead of silently dropping text.
 *
 *   node guidon-ios/tools/export-reference.mjs
 *
 *   reference.json          pages and tables
 *   library-index.json      the publications
 *   library-<id>.json       one publication's text
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { assembleBank } from "../../guidon-app/tools/assemble-bank.mjs";

const WEB = fileURLToPath(new URL("../../guidon-app/src/", import.meta.url));
const OUT = fileURLToPath(new URL("../GuidonNative/Resources/Generated/", import.meta.url));
const { data } = assembleBank();
const html = readFileSync(WEB + "index.html", "utf8");

const fail = (why) => { throw new Error("export-reference: " + why); };
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v) => (Array.isArray(v) && v.length ? v : undefined);
const sources = (v) => (Array.isArray(v) ? v : []).filter((s) => s && s.pub)
  .map((s) => ({ pub: s.pub, edition: text(s.edition), para: text(s.para), quoteKind: text(s.quoteKind) }));
const between = (source, from, to) => {
  const a = source.indexOf(from), b = source.indexOf(to, a);
  if (a < 0 || b < 0) fail("could not find " + from.trim().slice(0, 60) + "; update the anchors");
  return source.slice(a, b);
};

// ---------------------------------------------------------------- blocks

const T = (t) => ({ kind: "text", text: t });
const NOTE = (t) => ({ kind: "note", text: t });
const WARN = (t) => ({ kind: "warning", text: t });
const BULLETS = (items) => ({ kind: "bullets", items });
const SOURCES = (s) => ({ kind: "sources", sources: sources(s) });
/** A titled entry: a sentence or two, maybe a list and a link. */
const ITEM = (title, body, more = {}) => ({ kind: "item", title: String(title), text: text(body), ...more });
const COPY = (title, body) => ({ kind: "copy", title, text: body });

const link = (u) => {
  if (!text(u)) return undefined;
  const url = /^https?:\/\//.test(u) ? u : "https://" + u;
  // Some entries name an app or two sites instead of one address: those stay as text.
  return /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(url) ? url : undefined;
};
const site = (x) => { const url = link(x.url); return url ? { url } : text(x.url) ? { detail: x.url } : {}; };

const LABELS = {
  brs: "Blended Retirement System", limits2026: "2026 contribution limits", ets_finance: "Money before you leave", va_financial: "VA disability pay",
  bdd: "Benefits Delivery at Discharge", dd214: "Your DD-214", ides_ldes: "IDES and LDES", ides: "IDES", ldes: "LDES", va_claim_tracker: "Filing the VA claim",
  ai_prompt_activity: "Using AI to find a salary range", pay_d: "Pay", series_d: "Job series", mos_crosswalk: "Finding your series from your MOS",
  srbNote: "Selective Retention Bonus", ARNG: "Army National Guard", USAR: "Army Reserve", ncoesStep: "Schooling and promotion", systemsAndPOC: "Systems and who to ask",
  applicationBoardMOS: "MOSs that need an application or board", fy26Snapshot: "FY26 snapshot", self: "Self-development", d: "About",
  redflags: "Red flags", ranking_d: "How applicants are ranked", prep_items: "Prepare", candidate_items: "Things you can ask for", source_milper: "Source", sourceMilper: "Source", overstrengthRestricted: "Over strength or restricted", shortageGrowth: "Short or growing", governingRegs: "Regulations", threeGateRule: "The three gates", prep: "Before the conversation", list: "The funds", allocation_examples: "Example mixes", sitrep: "SITREP",
};
const human = (key) => LABELS[key] || key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Every shape of list entry in the bank, spelled out so a new one is noticed. */
function item(o, at) {
  const has = (...keys) => keys.every((k) => k in o);
  const known = (...keys) => { const extra = Object.keys(o).filter((k) => !keys.includes(k)); if (extra.length) fail(`${at}: unknown field ${extra.join(", ")}`); };
  const src = o.source ? { sources: sources(o.source) } : {};
  if (has("you", "match")) { known("you", "auto", "match", "total"); return ITEM("You put in " + o.you, `Automatic ${o.auto}, match ${o.match}, total ${o.total}.`); }
  if (has("label", "value")) { known("label", "value", "was"); return ITEM(o.label, o.value, { detail: text(o.was) && "Before: " + o.was }); }
  if (has("pct", "approx_monthly")) { known("pct", "approx_monthly", "note"); return ITEM(o.pct + "%", o.approx_monthly, { detail: text(o.note) }); }
  if (has("pct", "benefit")) { known("pct", "benefit", "verifiedAgainst"); return ITEM(o.pct + "%", o.benefit); }
  if (has("name", "pct")) { known("name", "pct", "d"); return ITEM(`${o.name}, ${o.pct}%`, o.d); }
  if (has("code", "risk")) { known("code", "name", "d", "risk", "return", "bestFor", "verifiedAgainst"); return ITEM(`${o.code} Fund: ${o.name}`, o.d, { items: [`Risk: ${o.risk}`, `Return: ${o.return}`, `Best for: ${o.bestFor}`] }); }
  if (has("label", "alloc")) { known("label", "alloc"); return ITEM(o.label, o.alloc); }
  if (has("days", "items")) { known("days", "label", "color", "items"); return ITEM(o.label, undefined, { detail: daysOut(o.days), items: o.items.map(plain) }); }
  if (has("days")) { known("days", "label", "d"); return ITEM(o.label, o.d, { detail: daysOut(o.days) }); }
  if (has("block")) { known("block", "label", "d"); return ITEM(`Block ${o.block}: ${o.label}`, o.d); }
  if (has("step", "deadline")) { known("step", "label", "d", "deadline", "status"); return ITEM(`${o.step}. ${o.label}`, o.d, { detail: text(o.deadline) }); }
  if (has("subject", "body")) { known("id", "label", "subject", "body"); return COPY(o.label, `Subject: ${o.subject}\n\n${o.body}`); }
  if (has("why") && (o.good || o.bad)) { known("good", "why", "bad"); return ITEM(o.good ? "Strong: " + o.good : "Weak: " + o.bad, o.why, { detail: o.good && o.bad ? "Instead of: " + o.bad : undefined }); }
  if (has("woMos")) { known("woMos", "title", "feeder", "notes"); return ITEM(`${o.woMos} ${o.title}`, o.notes, { detail: o.feeder.length ? "Feeder MOS: " + o.feeder.join(", ") : undefined }); }
  if (has("grade", "institutional")) { known("grade", "label", "theme", "institutional", "operational", "self"); return ITEM(`${o.grade}: ${o.label}`, o.theme, { items: ["institutional", "operational", "self"].flatMap((k) => o[k].map((x) => `${human(k)}: ${plain(x)}`)) }); }
  if (has("measure", "horizon")) {
    known("id", "title", "domain", "variation", "competency", "rank", "horizon", "measure", "source", "tags", "domainLabel");
    return ITEM(o.title, o.measure, { detail: [o.rank === "all" ? "Any rank" : o.rank, o.domainLabel, o.horizon + " term"].join(", "), ...src });
  }
  if (has("k", "prompt")) { known("k", "label", "prompt"); return ITEM(o.label, o.prompt); }
  if (has("posting", "candidate")) { known("posting", "candidate"); return ITEM("They ask for: " + o.posting, o.candidate); }
  if (has("when", "tip")) { known("when", "below", "tip"); return ITEM(human(o.when), o.tip); }
  const title = o.name ?? o.label ?? o.title ?? o.item ?? o.type ?? o.cat ?? o.part ?? o.heading ?? o.code ?? o.status ?? o.grade;
  if (!text(title)) fail(`${at}: no title in ${JSON.stringify(o).slice(0, 160)}`);
  known("id", "name", "label", "title", "item", "type", "cat", "part", "heading", "code", "status", "grade", "d", "desc", "body", "text", "rationale", "detail", "system",
    "points", "items", "bullets", "steps", "skills", "examples", "contact", "url", "source", "color", "icon", "accent", "domain", "example", "help", "options", "max", "note",
    "verifiedAgainst", "key", "mandatory");
  // `type` is a code ("mental_health", "textarea") wherever the entry also has a name.
  const extra = [text(o.system), text(o.contact)].filter(Boolean);
  const bullets = [o.points, o.items, o.bullets, o.steps, o.skills, o.examples].find(Array.isArray);
  return ITEM(title, o.d ?? o.desc ?? o.body ?? o.text ?? o.rationale ?? o.detail ?? o.help ?? o.note, {
    detail: extra.length ? extra.join(", ") : typeof o.points === "number" ? o.points + " points" : text(o.example) ? "Example: " + o.example : undefined,
    items: bullets && list(bullets.map(plain)), ...site(o), ...src,
  });
}
const daysOut = (n) => n > 0 ? `${n} days out` : n === 0 ? "Separation day" : `${-n} days after`;
const plain = (v) => typeof v === "string" ? v : text(v.name ?? v.label ?? v.t) ? [v.name ?? v.label ?? v.t, v.d ?? v.desc ?? v.body].filter(Boolean).join(": ") : fail("list entry " + JSON.stringify(v).slice(0, 120));

const SKIP = new Set(["title", "id", "asOf", "icon", "color", "accent", "verifiedAgainst", "verifiedKeyPoints", "version", "label"]);
const OWN_LIST = new Set(["rows", "list", "ratings", "steps", "milestones", "timeline_items", "keyBlocks", "elements", "types", "groups", "paths", "factors", "categories", "prompts", "buckets", "keyPoints"]);
const PLAIN = new Set(["intro", "d", "body", "text"]);
const QUIET = new Set(["note", "key", "tip"]);

/** A nested object of the bank as sections. Text directly inside it leads; each nested part gets its own section. */
function sectionsOf(value, title, at) {
  const lead = [], own = [], rest = [];
  for (const [key, v] of Object.entries(value)) {
    const here = at + "." + key;
    if (SKIP.has(key) || v == null) continue;
    if (key === "source") lead.push(SOURCES(v));
    else if (typeof v === "string") {
      if (!v.trim()) continue;
      lead.push(PLAIN.has(key) ? T(v) : QUIET.has(key) ? NOTE(v) : key === "warning" || key === "disclaimer" ? WARN(v) : ITEM(human(key), v));
    } else if (typeof v === "number" || typeof v === "boolean") lead.push(ITEM(human(key), String(v)));
    else if (Array.isArray(v)) {
      if (!v.length) continue;
      const blocks = typeof v[0] === "string" ? [BULLETS(v)] : v.map((o) => item(o, here));
      // "Rows" under "Match" says nothing: such a list belongs to its parent.
      if (OWN_LIST.has(key)) own.push(...blocks); else rest.push({ title: human(key), blocks });
    } else rest.push(...sectionsOf(v, human(key), here));
  }
  // Sources read best at the end.
  lead.sort((a, b) => (a.kind === "sources") - (b.kind === "sources"));
  lead.splice(lead.findIndex((b) => b.kind === "sources") >>> 0, 0, ...own);
  if (!lead.length && rest.length) { rest[0] = { ...rest[0], title: title && rest.length === 1 ? title : rest[0].title }; return rest; }
  return [{ title, blocks: lead }, ...rest];
}

const pages = [];
function page(shelf, id, title, summary, sections, extra = {}) {
  const kept = sections.filter((s) => s.blocks.length);
  if (!kept.length) fail("empty page " + id);
  pages.push({ id, shelf, title, summary, sections: kept, ...extra });
}
const topic = (shelf, id, title, summary, value, warning) =>
  page(shelf, id, title, summary, sectionsOf(value, undefined, id), warning ? { warning } : {});

// ---------------------------------------------------------------- pages from the bank

const F = data.finance;
topic("money", "money-brs", "Retirement and TSP", "The Blended Retirement System, the match and this year's limits.", F.brs, F.disclaimer);
topic("money", "money-funds", "TSP funds", "What each fund holds and who it suits.", F.funds, F.disclaimer);
topic("money", "money-budget", "Budget", "A starting split for your pay.", F.budget, F.disclaimer);
topic("money", "money-debt", "Credit and debt", "What to pay off first, and why.", F.credit_debt, F.disclaimer);
topic("money", "money-predatory", "Predatory lending", "Your protections, the red flags and better options.", F.predatory, F.disclaimer);
topic("money", "money-ets", "Money before you leave", "A countdown for the last year.", F.ets_finance, F.disclaimer);
topic("money", "money-va", "VA disability pay", "Rates and how ratings combine.", F.va_financial, F.disclaimer);
topic("money", "money-salary", "Salary negotiation", "Research, the conversation and emails to copy.", F.salary_negotiation, F.disclaimer);

const R = data.resilience;
page("health", "health-domains", "Domains of readiness", "Physical, mental, spiritual and more, with what to practice.", [{ blocks: [T(R.note)] }, { blocks: R.domains.map((o) => item(o, "resilience.domains")) }], { warning: R.disclaimer });
page("health", "health-skills", "Resilience skills", "Short techniques you can use today.", [{ blocks: R.skills.map((o) => item(o, "resilience.skills")) }], { warning: R.disclaimer });
page("health", "health-help", "Where to get help", "Call or text 988, then press 1, for the Veterans and Military Crisis Line.", [{ blocks: R.resources.map((o) => item(o, "resilience.resources")) }]);

const X = data.transition;
topic("transition", "ets-timeline", "Transition timeline", "What to do, counted back from your last day.", X.timeline, X.disclaimer);
topic("transition", "ets-bdd", "Benefits Delivery at Discharge", "File the VA claim before you leave.", X.bdd, X.disclaimer);
topic("transition", "ets-claim", "Filing the VA claim, step by step", "Seven steps, with deadlines.", X.va_claim_tracker, X.disclaimer);
topic("transition", "ets-dd214", "Your DD-214", "Which blocks to check before you sign.", X.dd214, X.disclaimer);
topic("transition", "ets-ides", "IDES and LDES", "Medical separation, in plain words.", X.ides_ldes, X.disclaimer);
topic("transition", "ets-paths", "Career paths", "Where Soldiers go next.", X.career, X.disclaimer);
topic("transition", "ets-jobs", "Job search", "Resources and resume basics.", X.job_search, X.disclaimer);
topic("transition", "ets-federal", "Federal hiring", "Series, preference, resumes and assessments.", X.federal_hiring, X.disclaimer);
page("transition", "resources", "Find help and jobs", "Vetted sites, by topic.",
  [{ blocks: [T(data.resources.note)] }].concat(data.resources.categories.map((c) => ({ title: c.name, blocks: c.items.map((o) => item(o, "resources." + c.id)) }))), { warning: data.resources.disclaimer });

const C = data.career;
topic("career", "career-reclass", "Reclassing", "The three gates, and who to talk to.", C.reclassPolicy, C.disclaimer);
topic("career", "career-snapshot", "FY26 in and out calls", "Which MOSs were short and which were over strength.", C.fy26Snapshot, C.disclaimer);
topic("career", "career-schooling", "Schooling and promotion", "What each grade requires.", C.ncoesStep, C.disclaimer);
page("career", "career-warrant", "Warrant officer feeders", "Which MOS feeds which warrant specialty.", [{ blocks: C.woFeeder.map((o) => item(o, "career.woFeeder")) }], { warning: C.disclaimer });

const I = data.idp;
page("career", "idp", "Self-development and your IDP", "Goals by grade, SMART goals and DA Form 7906.", [
  { blocks: [T(I.note)] },
  { title: "Three domains", blocks: I.domains.map((o) => item(o, "idp.domains")) },
  { title: "By grade", blocks: I.roadmap.map((o) => item(o, "idp.roadmap")) },
  { title: "Ways to build each competency", blocks: Object.entries(I.competencyActions).map(([k, v]) => ITEM(k, undefined, { items: v })) },
  { title: "Kinds of self-development", blocks: I.selfDevVariations.map((o) => item(o, "idp.selfDevVariations")) },
  { title: "Writing a SMART goal", blocks: [...I.smartFramework.letters.map((o) => item(o, "idp.smart")), NOTE("Example: " + I.smartFramework.example), SOURCES(I.smartFramework.source)] },
  { title: "What DA Form 7906 asks", blocks: [...I.planner7906.map((o) => item(o, "idp.planner")), NOTE(I.formBasis)] },
  { title: "Goals you can borrow", blocks: I.goalTemplates.map((o) => item(o, "idp.goals")) },
  { title: "Questions to ask yourself", blocks: [BULLETS(I.reflection)] },
], { warning: I.disclaimer });

const W = data.writing;
topic("leading", "writing-bullets", "Writing bullets", "Strong verb, what you did, what changed.", W.bullet, W.disclaimer);
page("leading", "writing-memo", "Memorandums", "The format in AR 25-50.", [
  { blocks: [T(W.memo.intro), BULLETS(W.memo.rules)] },
  { title: "The parts", blocks: W.memo.fields.filter((f) => f.example).map((f) => Array.isArray(f.example) ? ITEM(f.label, undefined, { items: f.example }) : ITEM(f.label, f.example)) },
  { title: "A finished example", blocks: [COPY(W.memo.example.title, W.memo.example.text), NOTE(W.memo.example.note)] },
], { warning: W.disclaimer });
page("leading", "writing-sitrep", "SITREPs", "Tell higher what is happening, in order.", [
  { blocks: [T(W.sitrep.intro), ...W.sitrep.lines.map((l) => ITEM(l.label, l.example))] },
  { title: "A finished example", blocks: [COPY(W.sitrep.example.title, W.sitrep.example.lines.map((l) => `${l.label}: ${l.text}`).join("\n")), NOTE(W.sitrep.example.note)] },
], { warning: W.disclaimer });
topic("transition", "writing-resume", "A resume, worked through", "From master resume to cover letter.", W.resume_example, W.disclaimer);

// ---------------------------------------------------------------- text the web app keeps in its own code

/** Runs a web screen against a stand-in page and returns what it wrote. */
function draw(run) {
  const node = (tag, attrs = {}, kids = []) => {
    const n = { tag, text: attrs.text || "", kids: [...kids], style: {}, classList: { add() {} }, addEventListener() {}, setAttribute() {}, appendChild(k) { n.kids.push(k); return k; } };
    return n;
  };
  const mount = node("div");
  return Promise.resolve(run(node, mount)).then(() => mount);
}
function harvest(mount) {
  const sections = [{ blocks: [] }];
  const add = (b) => sections.at(-1).blocks.push(b);
  const walk = (n) => {
    const [tag, ...cls] = n.tag.split(".");
    if (tag === "button" || tag === "h2") return;
    if (cls.includes("eyebrow")) { sections.push({ title: n.text, blocks: [] }); return; }
    if (tag === "ul") { add(BULLETS(n.kids.map((k) => k.text))); return; }
    if (cls.includes("card")) { const [k, ...v] = n.kids; add(ITEM(k.text, v.length === 1 ? v[0].text : undefined, v.length > 1 ? { items: v.map((x) => x.text) } : {})); return; }
    if (cls.includes("ob-plan-cat")) { add(ITEM(n.text)); return; }
    if (n.text) {
      const last = sections.at(-1).blocks.at(-1);
      if (last?.kind === "item" && !last.text && !last.items && (tag === "div" || tag === "p")) last.text = n.text;
      else add(T(n.text));
    }
    n.kids.forEach(walk);
  };
  walk(mount);
  return sections;
}

const G = { util: { clear() {}, onFlush() {} } };
const sandbox = { window: { G }, G, location: {}, document: {}, setTimeout, clearTimeout, console };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
const fitness = await draw(async (node, mount) => {
  G.util.el = node;
  vm.runInContext(readFileSync(WEB + "app-modules/fitness.js", "utf8"), sandbox);
  await G.fitness.render(mount);
});
vm.runInContext(readFileSync(WEB + "app-modules/aft-scoring.js", "utf8"), sandbox);
vm.runInContext(readFileSync(WEB + "app-modules/records.js", "utf8"), sandbox);
const fitnessSections = harvest(fitness).filter((s) => s.title !== "Related");
if (fitnessSections.length < 9) fail("the fitness screen came out short");
page("fitness", "fitness-tests", "Tests of record", "The AFT, the Combat Field Test, and which one you take.", fitnessSections);

const ppwSource = between(html, "  const PPW = {", "  // Weapons points are hit-count based");
const weaponsSource = between(html, "  const WPN_TABLES = {", "  function weaponPts(");
const aftSource = between(html, "  function aftPts(score) {", "  async function renderPoints(");
const civEdMax = /function sgtCapsFromSeed\(\)[\s\S]*?\n  \}/.exec(html);
if (!civEdMax) fail("sgtCapsFromSeed moved");
const overviews = between(html, "    function buildCentralizedBody() {", "    function buildBody() {");
const points = vm.runInNewContext(`const G = { store: { pointsRules: () => seed } }, store = G.store;
${civEdMax[0]}
${ppwSource}
${weaponsSource}
${aftSource}
const body = mount, util = { clear() {} };
${overviews}
buildCentralizedBody(); const split = mount.kids.length; buildCompareBody();
({ PPW: { reg: PPW.reg, total: PPW.total, ranks: ["SGT", "SSG"].map((k) => ({ id: k, ...PPW[k], caps: { ...PPW[k].caps } })) }, WPN_TABLES, aft: Array.from({ length: 501 }, (_, s) => aftPts(s)), split })`,
(() => {
  const node = (tag, attrs = {}, kids = []) => ({ tag, text: attrs.text || "", kids: [...kids], appendChild(k) { this.kids.push(k); return k; } });
  const mount = node("div");
  return sandbox.points = { seed: data.points, el: node, mount };
})());
const { mount: overview } = sandbox.points;
page("career", "promotion-senior", "Promotion to SFC and above", "There is no points total. A board ranks your file.", harvest({ ...overview, kids: overview.kids.slice(0, points.split) }));
page("career", "promotion-compare", "SGT and SSG side by side", "The same system with different numbers.", harvest({ ...overview, kids: overview.kids.slice(points.split) }));

const caps = (r) => ({ training: r.caps.training, awards: r.caps.awards, militaryEducation: r.caps.milEd, civilianEducation: r.caps.civEd });
const promotion = {
  regulation: points.PPW.reg, total: points.PPW.total,
  ranks: points.PPW.ranks.map((r) => ({ id: r.id, title: r.label, school: r.pme, caps: caps(r), weaponsMax: r.weaponsMax, aftMax: r.aftMax, residentMax: r.residentMax, correspondenceMax: r.cbtMax, combatZoneMax: r.czMax })),
  weapons: Object.entries(points.WPN_TABLES).map(([id, w]) => ({ id, title: w.label, maxHits: w.maxHits, points: { SGT: hits(w.SGT, w.maxHits), SSG: hits(w.SSG, w.maxHits) } })),
  aftPoints: points.aft,
};
/** Points by hit count, from none to a perfect score. */
function hits(row, max) { return Array.from({ length: max + 1 }, (_, n) => row[n] || 0); }
for (const r of promotion.ranks) for (const n of [...Object.values(r.caps), r.weaponsMax, r.aftMax, r.residentMax, r.correspondenceMax, r.combatZoneMax]) if (!Number.isInteger(n)) fail("promotion cap missing for " + r.id);

const AS = G.aftScoring;
// The tables are private to the module, so read them back through its own lookup.
const aftTables = vm.runInContext("(" + between(readFileSync(WEB + "app-modules/aft-scoring.js", "utf8"), "  var TABLES = {", "\n  };").replace("  var TABLES = ", "") + "\n})", sandbox);
const aft = {
  ageBands: [...AS.AGE_BANDS], source: { pub: AS.SOURCE.pub, edition: AS.SOURCE.edition },
  combatMOS: [...G.fitness.AFT_COMBAT_MOS], fieldTestOnlyMOS: [...G.fitness.CFT_EXTRA_MOS],
  events: AS.EVENT_ORDER.map((k) => {
    const e = AS.EVENTS[k];
    return { id: k, title: e.label, short: e.short, unit: e.unit, higherIsBetter: e.better === "higher", step: e.inputStep || 1, max: e.inputMax, male: aftTables[k].M, female: aftTables[k].F };
  }),
};
for (const e of aft.events) if (e.male.length !== aft.ageBands.length || e.female.length !== aft.ageBands.length) fail("AFT table for " + e.id);

// ---------------------------------------------------------------- forms, counseling, PRT

const forms = {
  disclaimer: data.forms.disclaimer,
  categories: data.forms.categories.map((c) => ({ id: c.id, title: c.title })),
  forms: data.forms.forms.map((f) => ({
    id: f.id, number: f.form, title: f.title, category: f.category, edition: text(f.edition), purpose: text(f.purpose), who: text(f.who), when: text(f.when),
    reference: text(f.ref), sources: sources(f.source), checks: list((f.checks || []).map((c) => ({ question: c.q, answer: c.a }))),
    uses: list((f.useCases || []).map((u) => ({ title: u.title, situation: u.situation, action: u.action, rarity: u.rarity, sources: sources(u.source) }))),
    libraries: list(f.libraries), tables: list(f.tables),
    sections: f.sections.map((s) => ({
      title: s.name,
      fields: s.fields.map((q) => {
        if (!["text", "date", "textarea", "bullets", "select", "citation", "static", "faultpicker"].includes(q.type)) fail("form field type " + q.type);
        return {
          id: q.id, label: q.label, kind: q.type === "textarea" || q.type === "citation" ? "long" : q.type === "faultpicker" ? "text" : q.type,
          example: Array.isArray(q.example) ? q.example.join("\n") : text(q.example), guide: text(q.guide), options: list(q.options), maxLines: q.maxLines, maxCharacters: q.maxChars,
        };
      }),
    })),
  })),
  phrases: Object.entries(data.forms.libraries).map(([id, l]) => ({ id, title: l.title, note: text(l.note), items: l.bullets.map((b) => ({ title: b.label, text: b.text })) })),
  tables: Object.entries(data.forms.tables).map(([id, t]) => ({ id, title: t.title, rows: t.rows.map((r) => ({ key: r.k, value: r.v })) })),
};
const ids = new Set([...forms.phrases, ...forms.tables].map((x) => x.id));
for (const f of forms.forms) for (const id of [...(f.libraries || []), ...(f.tables || [])]) if (!ids.has(id)) fail(f.id + " names missing " + id);

page("leading", "counseling-skills", "Counseling skills", "Twelve short lessons, from ATP 6-22.1.", [{ blocks: [T(data.counsel.note)] }, { blocks: data.counsel.skills.map((o) => item(o, "counsel.skills")) }], { warning: data.counsel.disclaimer });
const lines = (o) => Object.fromEntries(["purpose", "keyPoints", "plan", "leader"].map((k) => [k, (o[k] || []).map((b) => ({ text: b.text, tier: b.tier, sources: sources(b.source) }))]));
const counseling = {
  disclaimer: data.counsel.disclaimer, tiers: data.counsel_bullets.tiers,
  examples: data.counsel.examples.map((e) => ({ id: e.id, title: e.title, category: e.category, purpose: text(e.purpose), keyPoints: text(e.keyPoints), plan: text(e.plan), leader: text(e.leader), remarks: text(e.remarks), sources: sources(e.source) })),
  topics: Object.entries(data.counsel_bullets.byCategory).map(([name, o]) => ({ name, ...lines(o) })),
};

const drills = data.prt.drills.map((d) => ({
  id: d.id, title: d.name, short: d.abbr, purpose: d.purpose,
  cadence: d.cadence && d.cadence.moderate ? `Slow ${d.cadence.slow}, moderate ${d.cadence.moderate} ${d.cadence.unit}` : undefined,
  repetitions: text(d.repRule?.note),
  exercises: d.exercises.map((e) => ({ id: e.id, title: e.name, counts: e.counts ?? undefined, start: e.startingPosition, movement: e.movementDescription, isUnverified: e.sourceStatus !== "verified", sources: sources(e.source) })),
}));

const M = data.mockboard;
const mockBoard = {
  reportingIntro: M.reporting.intro, steps: M.reporting.steps.map((s) => ({ title: s.t, detail: s.d })), tips: M.reporting.tips,
  rubric: M.rubric.map((r) => ({ id: r.id, name: r.name, weight: r.weight, detail: r.d })),
  answerScale: M.answerScale.map((a) => ({ id: a.id, label: a.label, points: a.points, detail: a.d })),
  compositionIntro: M.composition.intro, composition: M.composition.points, disclaimer: M.disclaimer,
};
if (!mockBoard.rubric.some((r) => r.id === "knowledge")) fail("the mock board rubric lost its knowledge measure");

const records = G.records.GROUPS.map((g, i) => ({ title: g.title, why: g.why, items: g.items.map((t, j) => ({ id: `rec-${i}-${j}`, text: t })) }));

const reference = {
  schema: 1, pages, promotion, aft, forms, counseling, drills, mockBoard, records,
  career: {
    disclaimer: C.disclaimer, asOf: C.asOf, fields: C.cmfs.map((f) => ({ id: f.id, title: f.name, certifications: list(C.civilianCertsByCMF[f.id]) })),
    jobs: C.mos.map((m) => ({ code: m.code, title: m.title, field: m.cmf, lineScore: text(m.lineScore), fitness: text(m.opat), notes: text(m.notes), status: m.status })),
  },
};

// ---------------------------------------------------------------- library

const libraryJS = readFileSync(WEB + "app-modules/library.js", "utf8");
const docs = /const DOCS = JSON\.parse\((".*")\);/.exec(libraryJS);
if (!docs) fail("DOCS moved in library.js");
const library = JSON.parse(JSON.parse(docs[1]));

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^(library-.*|reference)\.json$/.test(f)) rmSync(OUT + f);
const write = (name, value) => { const json = JSON.stringify(value); writeFileSync(path.join(OUT, name), json); return json.length; };
const size = write("reference.json", reference);
write("library-index.json", library.map((d) => ({ id: d.id, citation: d.citation, title: d.title, note: text(d.note), pageCount: d.pages.length })));
let librarySize = 0;
for (const d of library) {
  librarySize += write(`library-${d.id}.json`, {
    pages: d.pages.map((p) => p.replace(/\r\n?/g, "\n")), contentsPages: d.tocPageIndices, sections: d.tocEntries.map((e) => typeof e === "string" ? e : e.title ?? e.label ?? e.text ?? fail("library contents entry " + JSON.stringify(e))),
  });
}
console.log(`reference.json ${(size / 1e6).toFixed(2)} MB: ${pages.length} pages, ${forms.forms.length} forms, ${counseling.examples.length} counseling examples, ${drills.length} drills, ${reference.career.jobs.length} jobs`);
console.log(`library ${(librarySize / 1e6).toFixed(2)} MB: ${library.length} publications, ${library.reduce((n, d) => n + d.pages.length, 0)} pages`);
