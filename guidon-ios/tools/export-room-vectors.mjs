/**
 * Plays two Study Rooms with the web app's OWN host and guest code and records
 * every message and what the guest made of it, so the Swift client is held to
 * what the web app really says. Companion to export-tool-vectors.mjs.
 *
 *   node guidon-ios/tools/export-room-vectors.mjs           rewrite the fixture
 *   node guidon-ios/tools/export-room-vectors.mjs --check   fail if it is stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

for (const f of ["room-schema.js", "studygroup.js"]) await import(new URL("../../guidon-app/src/app-modules/" + f, import.meta.url).href);
const S = globalThis.G.roomSchema, sg = globalThis.G.studyGroup;
const OUT = fileURLToPath(new URL("../Packages/GuidonCore/Tests/GuidonCoreTests/Fixtures/room-vectors.json", import.meta.url));

const ROOM = "ALPHA-BRAVO-42", GUEST = "GUESTAAA", OTHER = "GUESTBBB";
const cards = {
  c1: { q: "What is the first question?", a: "The first answer — with a dash.", category: "Leadership" },
  c2: { q: "What is the second question?", a: "The second answer.", category: "Land Navigation" },
};

function room(mode, deck, script) {
  let now = 1_000_000, issued = 0;
  const ctx = { now: () => now, token: () => "TOKEN" + "ABCDEFGH"[issued++] + "AAAAAAAAAA" };
  let host = sg.initHost({ room: ROOM, mode, self: { fp: "HOSTAAAA", name: "SGT Host" }, bankSig: "bank:2:x", deck, cards, now, token: ctx.token });
  host.scaleMax = 2;
  const make = (fp, name) => sg.initPeer({ room: ROOM, self: { fp, name }, bankSig: "guest", now });
  const peers = { [GUEST]: make(GUEST, "PFC Guest"), [OTHER]: make(OTHER, "SPC Other") };
  const steps = [];
  const wire = (frame, to) => {
    const v = S.validate(frame);
    if (!v.ok) throw new Error("export-room-vectors: the web app refuses its own frame: " + v.reason);
    return S.wireEncode(frame, to);
  };
  const view = () => {
    const p = peers[GUEST];
    return {
      join: p.terminal ? p.terminal.kind : p.joinState, seq: p.seq, seatNo: p.self.seatNo, phase: p.phase, mode: p.mode,
      turnSeat: p.turnSeat, question: p.cardText?.q ?? null, answer: p.cardText?.a ?? null, locked: !!p.lock,
      seats: p.seats.map((s) => [s.name, s.score, s.ready, s.done, s.online].join("|")),
    };
  };
  const toHost = (frame) => fromHost(sg.reduce(host, frame, { ...ctx, viaWire: true }));
  function fromHost(result) {
    host = result.state;
    const out = [...(result.effects || [])];
    if (result.bump) out.push(...sg.snapshotFrames(host));
    for (const { to, frame } of out) deliver(to, frame);
  }
  function deliver(to, frame) {
    const r = sg.reduce(peers[to], frame, ctx);
    peers[to] = r.state;
    const replies = (r.effects || []).map((e) => e.frame);
    if (to === GUEST) steps.push({ receive: wire(frame, to), replies: replies.map((f) => JSON.parse(wire(f, null))), view: view() });
    replies.forEach(toHost);
  }
  script({
    say(who, t, body, name) {
      const frame = sg.frameOf(peers[who], t, body);
      if (who === GUEST) steps.push({ send: name, value: body.value ?? null, wire: JSON.parse(wire(frame, null)) });
      toHost(frame);
    },
    host: (action) => fromHost(sg.act(host, action, ctx)),
    raw: (frame) => deliver(GUEST, frame),
    frame: (t, body) => sg.frameOf(host, t, body),
    seen: () => steps.filter((s) => s.receive).at(-1).receive,
    wait: (ms) => { now += ms; },
    token: () => peers[GUEST].self.token,
  });
  return { room: ROOM, name: "PFC Guest", fingerprint: GUEST, steps };
}

const join = (r) => {
  r.say(GUEST, "hello", { name: "PFC Guest", bankSig: "guest" }, "hello");
  r.host({ type: "admit", fp: GUEST });
  r.say(OTHER, "hello", { name: "SPC Other", bankSig: "guest" });
  r.host({ type: "admit", fp: OTHER });
  r.say(GUEST, "intent", { kind: "ready" }, "ready");
  r.raw(r.frame("ping", { n: 7 }));
  r.host({ type: "start" });
};
const rooms = [
  room("board", { category: null, timerSec: null, ids: ["c1", "c2"] }, (r) => {
    join(r);
    r.say(GUEST, "intent", { kind: "answer" }, "answered");
    r.say(OTHER, "intent", { kind: "score", value: 2, cardId: "c1" });
    r.say(GUEST, "intent", { kind: "advance-request" }, "askForNextCard");
    const old = JSON.parse(r.seen()).f;
    r.host({ type: "advance" });
    r.raw(old); // a late repeat
    r.raw({ ...r.frame("end", {}), from: OTHER }); // someone pretending to be the host
    r.host({ type: "advance" });
    r.raw(r.frame("end", { reason: "Done for today." }));
  }),
  room("relay", { category: "Leadership", timerSec: 60, ids: [] }, (r) => {
    join(r);
    r.host({ type: "advance" }); // the host plays first
    r.say(GUEST, "intent", { kind: "score", value: 5 }, "score");
    r.say(GUEST, "intent", { kind: "score", value: 9 }, "score");
    r.raw(r.frame("bye", {}));
  }),
];
const names = ["Leadership", "Land Navigation", "M4/M4A1 Carbine", "Drill & Ceremony"];
const codes = names.map((n) => [n, sg.mixedDeck.token(n)]);

const text = JSON.stringify({ rooms, codes }, null, 1) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== text) { console.error("room vectors are stale: run node guidon-ios/tools/export-room-vectors.mjs"); process.exit(1); }
  console.log("room vectors match the web app");
} else { writeFileSync(OUT, text); console.log("wrote", OUT, text.length); }
