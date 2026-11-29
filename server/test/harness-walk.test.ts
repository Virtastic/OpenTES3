// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-997: handle.walk's failure (wasm-build/harness-walk.mjs walkFailure, used by mp-harness.mjs)
// names the player and says where and why. s198 on 4a2a73a7 (gate g40b) failed "walk:0,1 never
// moved the player 10 units (6 attempts) — movement is blocked, or the pose mirror is dead": no
// player, no pose, no client state. Built here from the shape of that run: B at the spot all three
// clients snapped to, six 800 ms attempts, the mirror never moving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const MOD = join(ROOT, 'wasm-build', 'harness-walk.mjs');
const HARNESS = join(ROOT, 'wasm-build', 'mp-harness.mjs');
const opts = existsSync(join(ROOT, 'wasm-build')) && existsSync(HARNESS) ? {} : { skip: 'wasm-build/ is not part of the server image' };

type Pose = { x: number; y: number; z: number };
type Report = Record<string, unknown> & { n: number; verdict: string };
type Attempt = { i: number; ack: { id: number; ok: boolean; detail: string } | null; ackMs: number; dist: number; report: Report | null };
interface Mod {
  walkFailure(o: Record<string, unknown>): string;
  parseWalkReport(text: unknown): Report | null;
  reportLine(r: Report | null): string;
  walkVerdict(attempts: Attempt[], sawMirror: number): string;
  flatDist(a: Pose | null, b: Pose | null): number;
  WALK_MIRRORS: string[];
  WALK_MIRRORS_EXPR: string;
}
const load = async (): Promise<Mod> => await import(pathToFileURL(MOD).href) as Mod;

const SPOT: Pose = { x: -12500, y: -53100, z: 908 };
const TAIL = Array.from({ length: 30 }, (_, i) => `[mp] console line ${i + 1}`).join('\n');
// The client's walkReport for a walk that went nowhere (walkreport.lua finish + verdict).
const stuck = (n: number, verdict = 'blocked-by-body'): Report => ({
  n, dx: 0, dy: 1, ms: 800, frames: 24, sim: 0.8, paused: 0, wall: 0.8, moved: 0,
  from: { x: -12500, y: -53100, z: 908 }, to: { x: -12500, y: -53100, z: 908 },
  holds: { controls: true, ground: true, enc: 3, cap: 150, fatigue: 200 },
  near: { d: 0.4, dx: 0, dy: 0.4, id: 'player' }, yaw: 0, poses: 0, mirrorAge: 0.1, verdict,
});
const attempts = (report: (i: number) => Report | null): Attempt[] =>
  Array.from({ length: 6 }, (_, k) => ({ i: k + 1, ack: { id: 40 + k, ok: true, detail: '' }, ackMs: 35, dist: 0, report: report(k + 1) }));
const failure = (m: Mod, atts: Attempt[], extra: Record<string, unknown> = {}) => m.walkFailure({
  name: 'kc-b-mx2g5kdm', dx: 0, dy: 1, ms: 800, minDist: 10, tries: 6, from: SPOT, last: SPOT, attempts: atts,
  mirrors: { state: 'Joined', cell: '-2,-7', uiMode: 'none', stance: 'nothing', selfDivergence: '', restoreHold: '0' },
  luaErrors: [], logTail: TAIL, ...extra,
});

test('the failure names the player and the command, and keeps the old first line for anyone grepping it', opts, async () => {
  const m = await load();
  const msg = failure(m, attempts((i) => stuck(i)));
  const first = msg.split('\n')[0]!;
  assert.match(first, /^\[kc-b-mx2g5kdm\] walk:0,1 never moved the player 10 units \(6 attempts of 800 ms\)/);
  assert.ok(first.includes('movement is blocked, or the pose mirror is dead'));
});

test('the failure gives the start and last pose, each attempt\'s ack and report, the client mirrors and the log tail', opts, async () => {
  const m = await load();
  const msg = failure(m, attempts((i) => stuck(i)));
  assert.ok(msg.includes('pose mirror: from (-12500.0,-53100.0,908.0) to (-12500.0,-53100.0,908.0): 0.0 u'), msg);
  for (let i = 1; i <= 6; i++) assert.ok(msg.includes(`attempt ${i}: ack #${39 + i} ok in 35 ms, mirror 0.0 u; #${i} blocked-by-body: engine moved 0.0 u in 24 frames (0.8 s simulated of 0.8 s, 0 unsimulated)`), `attempt ${i}`);
  assert.ok(msg.includes('nearest body player 0.4 u at (0.0,0.4)'), 'the stacked body and where it stands');
  assert.ok(msg.includes('holds none, controls true, ground true, enc 3/150, fatigue 200'));
  assert.ok(msg.includes("the client's engine says: blocked-by-body"));
  assert.ok(msg.includes('client: state=Joined cell=-2,-7 uiMode=none stance=nothing selfDivergence=- restoreHold=0'), 'uiMode and the movement mirrors');
  assert.ok(msg.endsWith(`--- last logs ---\n${TAIL}`), 'the console tail closes the message');
});

test('it stays within what the harness prints: one line per attempt, the tail last, at most 5 Lua errors', opts, async () => {
  const m = await load();
  const lua = Array.from({ length: 9 }, (_, i) => `Lua error ${i}`);
  const msg = failure(m, attempts((i) => stuck(i)), { luaErrors: [...lua, ...lua] });
  const head = msg.split('\n--- last logs ---\n')[0]!.split('\n');
  // header, pose, 6 attempts, verdict, client, LUA header, 5 errors
  assert.equal(head.length, 1 + 1 + 6 + 1 + 1 + 1 + 5, head.join('\n'));
  assert.ok(head.includes('--- LUA ERRORS (9) ---'), 'distinct errors counted');
  assert.ok(head.every((l) => l.length < 600), 'no line runs away');
});

test('the verdict tells a dead mirror, an old engine and a paused client apart', opts, async () => {
  const m = await load();
  const moved = (n: number): Report => ({ ...stuck(n, 'moved'), moved: 96, mirrorAge: 6 });
  assert.match(m.walkVerdict(attempts(moved), 0), /ENGINE moved the body 576\.0 u \(moved\) but the pose mirror saw 0\.0 u/);
  assert.match(m.walkVerdict(attempts((n) => ({ ...stuck(n, 'moved'), moved: 1.5 })), 8), /the client's engine says: moved/,
    'a short walk the mirror saw is not a dead mirror');
  assert.match(failure(m, attempts(() => null)), /no walkReport \(an engine baked before OT3-997/);
  assert.match(m.walkVerdict(attempts(() => null), 0), /no walkReport from the client/);
  const paused = (n: number): Report => ({ ...stuck(n, 'paused'), sim: 0, paused: 24, ui: 'Interface', modes: ['Interface'], pageHold: true, near: undefined } as Report);
  const line = m.reportLine(paused(1));
  assert.ok(line.startsWith('#1 paused: engine moved 0.0 u in 24 frames (0.0 s simulated'), line);
  assert.ok(line.includes('ui Interface (seen Interface) pageHold'), line);
  assert.ok(!line.includes('nearest body'), 'no body near, none named');
});

test('parseWalkReport takes the mirror or nothing', opts, async () => {
  const m = await load();
  assert.equal(m.parseWalkReport(''), null);
  assert.equal(m.parseWalkReport(undefined), null);
  assert.equal(m.parseWalkReport('{not json'), null);
  assert.equal(m.parseWalkReport('{"n":1}'), null, 'no verdict, no report');
  assert.equal(m.parseWalkReport(JSON.stringify(stuck(3)))!.n, 3);
  assert.ok(Number.isNaN(m.flatDist(null, SPOT)));
  assert.equal(m.flatDist(SPOT, { x: -12500, y: -53090, z: 0 }), 10);
});

test('the mirrors expression reads window.omw.state and names the movement mirrors', opts, async () => {
  const m = await load();
  for (const k of ['uiMode', 'cell', 'selfSnap', 'selfDivergence', 'restoreHold', 'downed']) assert.ok(m.WALK_MIRRORS.includes(k), k);
  const fn = new Function('window', `return ${m.WALK_MIRRORS_EXPR};`) as (w: unknown) => string;
  const got = JSON.parse(fn({ omw: { state: { uiMode: 'Interface', cell: '-2,-7', selfSnap: null } } })) as Record<string, string>;
  assert.equal(got.uiMode, 'Interface');
  assert.equal(got.selfSnap, '');
  assert.deepEqual(JSON.parse(fn({})), Object.fromEntries(m.WALK_MIRRORS.map((k) => [k, ''])), 'no page state: empty, not a throw');
});

test('handle.walk throws walkFailure with each attempt\'s ack and walkReport', opts, () => {
  const h = readFileSync(HARNESS, 'utf8');
  const i = h.indexOf('handle.walk = async (dx, dy, ms = 2500, minDist = 40, tries = 6) => {');
  assert.ok(i > 0, 'handle.walk');
  const body = h.slice(i, h.indexOf('\n    };', i));
  assert.ok(h.includes("from './harness-walk.mjs'"), 'imports the module');
  assert.ok(body.includes('const ack = await handle.cmd(`walk:${dx},${dy},${ms}`);'), 'keeps each ack');
  assert.ok(body.includes("window.omw.state.walkReport||\"\""), 'reads the client\'s walkReport');
  assert.ok(body.includes('if (r && r.n !== lastN) { att.report = r; lastN = r.n; }'), 'only a new report belongs to the attempt');
  assert.ok(body.includes('throw new Error(walkFailure({ name, dx, dy, ms, minDist, tries, from, last, attempts, mirrors,'), 'throws walkFailure');
  assert.ok(body.includes('luaErrors: handle.luaErrors(), logTail: handle.logTail() }));'), 'with the Lua errors and the console tail');
  assert.ok(body.includes('`[${name}] no pose mirror before walk:'), 'the no-mirror error names the player too');
  assert.ok(!body.includes("never moved the player ${minDist} units`"), 'the anonymous one-liner is gone');
});
