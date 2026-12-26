/**
 * Hosts two Study Rooms with the web app's own room server and host code, so the
 * UI tests can join a real one. Each host lets anyone in, starts once they are
 * ready and moves on when it can. Runs until it is stopped.
 *
 *   node guidon-ios/tools/host-test-rooms.mjs <file to write the links to>
 */
import { renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const out = resolve(process.argv[2]);
process.chdir(fileURLToPath(new URL("../../guidon-app", import.meta.url)));
const { startRoomServer } = await import("../../guidon-app/tools/room-server.mjs");
const { nodeHost } = await import("../../guidon-app/tools/room-node-host.mjs");

const server = await startRoomServer({ loopback: true, port: 0 });
const cards = {
  c1: { q: "What does the Army value \"Duty\" ask of you?", a: "Fulfill your obligations.", category: "Army Values" },
  c2: { q: "Who is the Army's senior enlisted advisor?", a: "The Sergeant Major of the Army.", category: "Chain of Command" },
};
const wsBase = "127.0.0.1:" + server.port;
const rooms = [
  nodeHost({ wsBase, room: "ALPHA-BRAVO-42", name: "SGT Board", mode: "board", ids: Object.keys(cards), cards }),
  nodeHost({ wsBase, room: "ECHO-TANGO-07", name: "SGT Relay", mode: "relay", timerSec: 60 }),
];
await Promise.all(rooms.map((r) => r.ready));
setInterval(() => {
  for (const r of rooms) {
    const s = r.state();
    for (const p of r.pending()) r.act({ type: "admit", fp: p.fp });
    if (s.phase === "lobby" && s.seats.length > 1 && s.seats.every((x) => x.ready)) r.act({ type: "start" });
    if (s.phase === "play" && (s.mode === "relay" ? s.turnSeat === s.hostSeat : s.lock?.advance)) r.act({ type: "advance" });
  }
}, 300);

// xcodebuild hands TEST_RUNNER_X to the tests as X.
writeFileSync(out + ".part", [
  "TEST_RUNNER_ROOM_PLAIN='http://127.0.0.1:" + server.port + "/j/ALPHA-BRAVO-42'",
  "TEST_RUNNER_ROOM_SECURE='https://127.0.0.1:" + server.tlsPort + "/j/ECHO-TANGO-07#pin=" + server.identity.spkiSha256 + "'", "",
].join("\n"));
renameSync(out + ".part", out);
console.log("rooms open");
