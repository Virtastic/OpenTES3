// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-997: handle.walk's failure (wasm-build/harness-walk.mjs walkFailure, used by mp-harness.mjs)
// names the player and says where and why. s198 on 4a2a73a7 (gate g40b) failed "walk:0,1 never
// moved the player 10 units (6 attempts) — movement is blocked, or the pose mirror is dead": no
// player, no pose, no client state. Built here from the shape of that run: B at the spot all three
// clients snapped to, six 800 ms attempts, the mirror never moving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const MOD = join(ROOT, 'wasm-build', 'harness-walk.mjs');
const HARNESS = join(ROOT, 'wasm-build', 'mp-harness.mjs');
const opts = existsSync(join(ROOT, 'wasm-build')) && existsSync(HARNESS) ? {} : { skip: 'wasm-build/ is not part of the server image' };

type Pose = { x: number; y: number; z: number };
type Report = Record<string, unknown> & { n: number; verdict: string };
type Attempt = { i: number; dx?: number; dy?: number; why?: string; ack: { id: number; ok: boolean; detail: string } | null; ackMs: number; dist: number; report: Report | null };
interface Mod {
  walkFailure(o: Record<string, unknown>): string;
  parseWalkReport(text: unknown): Report | null;
  reportLine(r: Report | null): string;
  walkVerdict(attempts: Attempt[], sawMirror: number): string;
  flatDist(a: Pose | null, b: Pose | null): number;
  WALK_MIRRORS: string[];
  WALK_MIRRORS_EXPR: string;
  nextHeading(o: { want: Heading; cur: Heading; tried: Heading[]; report: Report | null; strict?: boolean }): Heading & { changed: boolean };
  headingAway(me: (Pose & { yaw?: number }) | null, others: Pose[]): Heading | null;
  toControl(wx: number, wy: number, yaw: number): Heading;
  sameHeading(a: Heading, b: Heading): boolean;
  headingText(h: Heading): string;
}
type Heading = { dx: number; dy: number; why?: string };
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
  srcMatch(first, /^\[kc-b-mx2g5kdm\] walk:0,1 never moved the player 10 units \(6 attempts of 800 ms\)/);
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
  srcMatch(m.walkVerdict(attempts(moved), 0), /ENGINE moved the body 576\.0 u \(moved\) but the pose mirror saw 0\.0 u/);
  srcMatch(m.walkVerdict(attempts((n) => ({ ...stuck(n, 'moved'), moved: 1.5 })), 8), /the client's engine says: moved/,
    'a short walk the mirror saw is not a dead mirror');
  srcMatch(failure(m, attempts(() => null)), /no walkReport \(an engine baked before OT3-997/);
  srcMatch(m.walkVerdict(attempts(() => null), 0), /no walkReport from the client/);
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
  const i = h.indexOf('handle.walk = async (dx, dy, ms = 2500, minDist = 40, tries = 6, opts = {}) => {');
  assert.ok(i > 0, 'handle.walk');
  const body = h.slice(i, h.indexOf('\n    };', i));
  assert.ok(h.includes("from './harness-walk.mjs'"), 'imports the module');
  assert.ok(body.includes('const ack = await handle.cmd(`walk:${head.dx},${head.dy},${ms}`);'), 'keeps each ack (of the heading walked, OT3-1026)');
  assert.ok(body.includes("window.omw.state.walkReport||\"\""), 'reads the client\'s walkReport');
  assert.ok(body.includes('if (r && r.n !== lastN) { att.report = r; lastN = r.n; }'), 'only a new report belongs to the attempt');
  assert.ok(body.includes('throw new Error(walkFailure({ name, dx, dy, ms, minDist, tries, from, last, attempts, mirrors,'), 'throws walkFailure');
  assert.ok(body.includes('luaErrors: handle.luaErrors(), logTail: handle.logTail() }));'), 'with the Lua errors and the console tail');
  assert.ok(body.includes('`[${name}] no pose mirror before walk:'), 'the no-mirror error names the player too');
  assert.ok(!body.includes("never moved the player ${minDist} units`"), 'the anonymous one-liner is gone');
});

// ---------------------------------------------------------------- OT3-1026: walk around a body
// s198's first try in the 88b3e8a1 sweep: B's six walk:0,1 attempts all "blocked-by-body ...
// nearest body Generated:0x10 58.1 u at (-9.5,57.4); yaw 0" -- A's body straight ahead, and
// handle.walk sent the same heading six times. The next heading comes from the diagnosis.
const S198 = (n: number, verdict = 'blocked-by-body', near = { d: 58.1, dx: -9.5, dy: 57.4, id: 'Generated:0x10' }, yaw = 0): Report =>
  ({ ...stuck(n, verdict), near, yaw });
const N = { dx: 0, dy: 1, why: 'asked' };

test('blocked by a body ahead: right, then left, then straight away from it, then nothing new', opts, async () => {
  const m = await load();
  const tried: Heading[] = [N];
  const r1 = m.nextHeading({ want: N, cur: N, tried, report: S198(1) });
  assert.deepEqual([r1.dx, r1.dy, r1.why, r1.changed], [1, 0, 'right', true], 'right of north first');
  tried.push(r1);
  const r2 = m.nextHeading({ want: N, cur: r1, tried, report: S198(2) });
  assert.deepEqual([r2.dx, r2.dy, r2.why], [-1, 0, 'left'], 'then left');
  tried.push(r2);
  const r3 = m.nextHeading({ want: N, cur: r2, tried, report: S198(3) });
  assert.equal(r3.why, 'away from Generated:0x10');
  assert.equal(r3.dy, -1, 'away from a body ahead is back, at full stride');
  assert.ok(r3.dx > 0.1 && r3.dx < 0.2, `and a little right, as the body stands a little left (${r3.dx})`);
  tried.push(r3);
  const r4 = m.nextHeading({ want: N, cur: r3, tried, report: S198(4) });
  assert.equal(r4.changed, false, 'every heading tried: keep the last');
  assert.deepEqual([r4.dx, r4.dy], [r3.dx, r3.dy]);
});

test('strict keeps the asked heading; a stall that is not a body keeps it too', opts, async () => {
  const m = await load();
  const strict = m.nextHeading({ want: N, cur: N, tried: [N], report: S198(1), strict: true });
  assert.deepEqual([strict.dx, strict.dy, strict.changed], [0, 1, false]);
  for (const v of ['paused', 'never-ticked', 'blocked', 'downed', 'moved']) {
    const r = m.nextHeading({ want: N, cur: N, tried: [N], report: S198(1, v) });
    assert.equal(r.changed, false, v);
  }
  assert.equal(m.nextHeading({ want: N, cur: N, tried: [N], report: null }).changed, false, 'no report (old engine): unchanged');
  // A detour that meets geometry moves on to the next heading.
  const right = { dx: 1, dy: 0, why: 'right' };
  const r = m.nextHeading({ want: N, cur: right, tried: [N, right], report: S198(2, 'blocked') });
  assert.deepEqual([r.dx, r.dy, r.why], [-1, 0, 'left']);
});

test('a heading that walks into the body is skipped, and the yaw turns the world offset into controls', opts, async () => {
  const m = await load();
  // The body right-front: right would walk into it, so left comes first.
  const rf = m.nextHeading({ want: N, cur: N, tried: [N], report: S198(1, 'blocked-by-body', { d: 58, dx: 30, dy: 50, id: 'x' }) });
  assert.equal(rf.why, 'left');
  // Facing east (yaw pi/2), a body due east is dead ahead: right is south, and away is backwards.
  assert.deepEqual(Object.values(m.toControl(58, 0, Math.PI / 2)).map((v) => Math.round(Number(v))), [0, 58]);
  const east = (n: number) => S198(n, 'blocked-by-body', { d: 58, dx: 58, dy: 0, id: 'x' }, Math.PI / 2);
  const tried: Heading[] = [N];
  for (const want of ['right', 'left', 'away from x']) {
    const r = m.nextHeading({ want: N, cur: tried.at(-1)!, tried, report: east(tried.length) });
    assert.equal(r.why, want);
    tried.push(r);
  }
  assert.deepEqual([tried[3]!.dx, tried[3]!.dy], [0, -1]);
  // A sideways walk asked for (s215's walk:300,0) keeps its size.
  const side = { dx: 300, dy: 0, why: 'asked' };
  const s = m.nextHeading({ want: side, cur: side, tried: [side], report: S198(1, 'blocked-by-body', { d: 50, dx: 50, dy: 0, id: 'x' }) });
  assert.deepEqual([s.dx, s.dy, s.why], [0, -300, 'right']);
});

test('s198 replayed: six pushes into the body never move, the retried headings do', opts, async () => {
  const m = await load();
  // A body 58 u ahead-left of a walker facing north. A step towards it (positive component along
  // the bearing) is stopped dead (actorconvexcallback.cpp); any other heading covers 80 u.
  const body = { x: -9.5, y: 57.4 };
  const run = (strict: boolean) => {
    const want: Heading = { dx: 0, dy: 1, why: 'asked' };
    let head: Heading = want, at = { x: 0, y: 0 };
    const tried: Heading[] = [want];
    for (let i = 0; i < 6; i++) {
      const w = { x: head.dx, y: head.dy }; // yaw 0: control = world
      const l = Math.hypot(w.x, w.y);
      const into = (w.x * (body.x - at.x) + w.y * (body.y - at.y)) / l > 0 && Math.hypot(body.x - at.x, body.y - at.y) < 64;
      if (!into) at = { x: at.x + (w.x / l) * 80, y: at.y + (w.y / l) * 80 };
      if (Math.hypot(at.x, at.y) > 10) return { moved: true, attempt: i + 1, head };
      const near = { d: Math.hypot(body.x - at.x, body.y - at.y), dx: body.x - at.x, dy: body.y - at.y, id: 'A' };
      const next = m.nextHeading({ want, cur: head, tried, report: S198(i + 1, 'blocked-by-body', near), strict });
      if (next.changed) { head = next; tried.push(next); }
    }
    return { moved: false, attempt: 6, head };
  };
  const loose = run(false);
  assert.ok(loose.moved, 'the walk gets out');
  assert.equal(loose.attempt, 2, 'on the first heading after the diagnosis');
  assert.equal(loose.head.why, 'right');
  assert.equal(run(true).moved, false, 'strict still pushes the asked heading (and says so)');
});

test('the failure lists the headings tried and marks each detour attempt', opts, async () => {
  const m = await load();
  const hs: Heading[] = [N, { dx: 1, dy: 0, why: 'right' }, { dx: -1, dy: 0, why: 'left' }, { dx: 0.165, dy: -1, why: 'away from A' }, { dx: 0.165, dy: -1, why: 'away from A' }, { dx: 0.165, dy: -1, why: 'away from A' }];
  const atts = attempts((i) => S198(i)).map((a, k) => ({ ...a, ...hs[k] }));
  const msg = failure(m, atts);
  assert.ok(msg.includes('  headings tried: walk:0,1, walk:1,0 (right), walk:-1,0 (left), walk:0.165,-1 (away from A)\n'), msg);
  assert.ok(msg.includes('  attempt 1: ack #40'), 'the asked heading: the line as before');
  assert.ok(msg.includes('  attempt 2: walk:1,0 (right), ack #41'), msg);
  assert.ok(msg.includes('  attempt 4: walk:0.165,-1 (away from A), ack #43'), msg);
  assert.ok(failure(m, atts, { strict: true }).includes('(away from A) (strict)\n'), 'a strict walk says so');
});

test('handle.walk retries by nextHeading after each attempt, logs each heading, and takes { strict }', opts, () => {
  const h = readFileSync(HARNESS, 'utf8');
  const i = h.indexOf('handle.walk = async (dx, dy, ms = 2500, minDist = 40, tries = 6, opts = {}) => {');
  assert.ok(i > 0, 'handle.walk takes opts');
  const body = h.slice(i, h.indexOf('\n    };', i));
  assert.ok(body.includes("if (tries && typeof tries === 'object') { opts = tries; tries = 6; }"), 'opts in place of tries');
  assert.ok(body.includes('const strict = opts?.strict === true;'));
  assert.ok(body.includes('nextHeading({ want, cur: head, tried, report: att.report, strict })'), 'the next heading from the diagnosis');
  assert.ok(body.includes('; trying ${headingText(next)}`);'), 'each heading change is logged');
  assert.ok(body.includes('covered ${att.dist.toFixed(1)} u on ${headingText(head)}'), 'a detour that worked is logged');
  assert.ok(body.includes('if (att.dist > minDist) {'), 'judged from the start, whichever way');
});

test('s198 and s870 use it: s198 heads away from a close member, s870 insists on its headings', opts, async () => {
  const m = await load();
  const S198F = join(ROOT, 'wasm-build', 'mp-scenarios', 's198-party-kill-credit.mjs');
  const sc = await import(pathToFileURL(S198F).href) as { presenceHeading(me: unknown, others: unknown[]): Heading; NEAR_U: number };
  // The failing shape: B on the mark facing north, A's fight ended 58 u north of it, C 160 u east.
  const b = { x: -12500, y: -53100, z: 908, yaw: 0 }, a = { x: -12509.5, y: -53042.6, z: 908 }, c = { x: -12340, y: -53100, z: 908 };
  const h = sc.presenceHeading(b, [a, c]);
  assert.ok(h.dy < 0, `B walks away from A, not into it (${m.headingText(h)})`);
  // C has nobody within NEAR_U: north, as it always walked.
  assert.deepEqual(sc.presenceHeading({ ...c, yaw: 0 }, [a, b]), { dx: 0, dy: 1 });
  assert.deepEqual(sc.presenceHeading({ ...b, yaw: undefined }, [a]), { dx: 0, dy: 1 }, 'no yaw: north');
  const s870 = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's870-stuck-way-out.mjs'), 'utf8');
  assert.ok(s870.includes('await a.walk(dx, dy, 2_500, 400, 1, { strict: true })'), 's870 wedge walks are strict');
});
