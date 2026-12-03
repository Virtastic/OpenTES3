// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1005: a mark is ONE BODY both players' probes show, placed or spawned, pinned by its tap key
// (wasm-build/mp-scenarios/_realfight.mjs bodyRow / bodyInBoth / netBodiesInBoth / bodyTarget /
// bodyDeadExpr / pinForBoth), and s59, s51, s109 and s164 read only that body. 0ed264dd's s59
// first try: the peer named a shore-spawn mudcrab (world.spawn net 1, -2,-9) beside the placed one
// 5 s before the one-shot pick, the probe's 'mudcrab' row was n 2, and "need the living, unique
// mudcrab visible to both clients" failed with nothing wrong.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_realfight.mjs');
const S = (f: string) => join(DIR, f);
const FILES = ['s59-spell-forward.mjs', 's51-npc-combat.mjs', 's109-fight-wild.mjs', 's164-real-melee-kill.mjs'];
const skip = existsSync(LIB) && FILES.every((f) => existsSync(S(f))) ? false : 'wasm-build/ is not in this build context';

type Row = { x: number; y: number; z: number; n?: number; dead?: boolean; guard?: boolean; puppet?: boolean; far?: boolean; hp?: number; net?: number | null; id?: string };
type Pose = { t: number; x: number; y: number; z: number };
type Body = { key: string; a: Row; b: Row; alone: boolean };
interface Lib {
  bodyRow: (row: Row | undefined, key: string) => Row | null;
  bodyInBoth: (pa: Record<string, Row>, pb: Record<string, Row>, rec: string, o?: { netOnly?: boolean }) => Body | null;
  netBodiesInBoth: (na: Record<string, string>, nb: Record<string, string>, pa: Record<string, Row>, pb: Record<string, Row>, me: { x: number; y: number } | null) => { id: string; rec: string; key: string; alone: boolean; d: number }[];
  bodyTarget: (probe: Record<string, Row>, last: Record<string, Pose>, rec: string, key: string, o?: { now?: number; freshMs?: number }) => (Row & { tap?: boolean }) | null;
  bodyDeadExpr: (rec: string, key: string) => string;
  pinForBoth: (ctx: unknown, a: unknown, b: unknown, rec: string, o?: Record<string, unknown>) => Promise<Body & { rec: string; moves: number }>;
  tapKeyOf: (row: Row) => string | null;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const NOW = 2_000_000;
// Seyda Neen's placed mudcrab (a content ref: '0x' FormId, no net id) and the shore spawn the peer
// named net 1 on 0ed264dd. The placed one's tap key is '<cf>:<index>' (index.html tapKey).
const PLACED_ID = '0x1074924', PLACED_KEY = '1:477476';
const placed = (o: Partial<Row> = {}): Row => ({ x: -11000, y: -71000, z: 40, n: 1, dead: false, puppet: true, hp: 20, id: PLACED_ID, ...o });
const spawn = (net: number, o: Partial<Row> = {}): Row => ({ x: -11800, y: -71900, z: 20, n: 1, dead: false, puppet: true, hp: 20, id: '@0x' + net, net, ...o });

test('OT3-1005: bodyInBoth pins the body both rows show, placed or spawned, n 2 included', { skip }, async () => {
  const { bodyInBoth, bodyRow, tapKeyOf } = await load();
  assert.equal(typeof bodyInBoth, 'function', '_realfight.mjs exports bodyInBoth');
  assert.equal(tapKeyOf(placed()), PLACED_KEY);
  // the 0ed264dd read: both rows the placed crab, n 2 (the spawn beside it): the old filter took nothing
  const m = bodyInBoth({ mudcrab: placed({ n: 2 }) }, { mudcrab: placed({ n: 2 }) }, 'mudcrab');
  assert.ok(m, 'one body on both, n 2');
  assert.equal(m!.key, PLACED_KEY);
  assert.equal(m!.alone, false);
  assert.equal(bodyInBoth({ mudcrab: placed() }, { mudcrab: placed() }, 'mudcrab')!.alone, true, 'the old case');
  assert.equal(bodyInBoth({ mudcrab: spawn(1, { n: 2 }) }, { mudcrab: spawn(1, { n: 2 }) }, 'mudcrab')!.key, 'n1');
  // each client nearest a different crab: no mark
  assert.equal(bodyInBoth({ mudcrab: placed({ n: 2 }) }, { mudcrab: spawn(1, { n: 2 }) }, 'mudcrab'), null);
  // dead, a guard, far, missing on B, a local-only runtime body (no net, '@' id)
  for (const o of [{ dead: true }, { guard: true }, { far: true }]) assert.equal(bodyInBoth({ mudcrab: placed(o) }, { mudcrab: placed() }, 'mudcrab'), null, JSON.stringify(o));
  assert.equal(bodyInBoth({ mudcrab: placed() }, {}, 'mudcrab'), null);
  const twin = { x: 1, y: 2, z: 3, id: '@0x99', n: 1 };
  assert.equal(bodyInBoth({ mudcrab: twin }, { mudcrab: twin }, 'mudcrab'), null, 'a runtime id differs per client: never a key');
  assert.equal(bodyInBoth({ mudcrab: placed() }, { mudcrab: placed() }, 'mudcrab', { netOnly: true }), null, 'netOnly: a named spawn only');
  assert.equal(bodyRow(spawn(1), 'n1')?.net, 1);
  assert.equal(bodyRow(spawn(2), 'n1'), null);
  assert.equal(bodyRow(placed(), PLACED_KEY)?.id, PLACED_ID);
  assert.equal(bodyRow(spawn(1), PLACED_KEY), null);
});

test('OT3-1005: netBodiesInBoth: a net id both name whose row on each client is that body, alone first', { skip }, async () => {
  const { netBodiesInBoth } = await load();
  assert.equal(typeof netBodiesInBoth, 'function', '_realfight.mjs exports netBodiesInBoth');
  const ME = { x: -12500, y: -53100 };
  const nets = { 29: 'scrib', 30: 'scrib', 31: 'scrib', 34: 'kwama forager', 40: 'rat' };
  const pa = { scrib: { ...spawn(30, { n: 3 }), x: -12450, y: -53100 }, 'kwama forager': { ...spawn(34), x: -12000, y: -53100 }, rat: { ...spawn(41), x: -12500, y: -53000 } };
  const pb = { scrib: { ...spawn(30, { n: 3 }), x: -12450, y: -53100 }, 'kwama forager': { ...spawn(34), x: -12000, y: -53100 }, rat: { ...spawn(41), x: -12500, y: -53000 } };
  const out = netBodiesInBoth(nets, nets, pa, pb, ME);
  // 29 is not the row (30 is: the second id of the record still counts); rat net 40 is named but the row is net 41
  assert.deepEqual(out.map((m) => `${m.rec}#${m.id}:${m.key}:${m.alone}`), ['kwama forager#34:n34:true', 'scrib#30:n30:false']);
  assert.equal(Math.round(out[1]!.d), 50);
  // B's scrib row another body: the scrib is no mark
  assert.deepEqual(netBodiesInBoth(nets, nets, pa, { ...pb, scrib: spawn(31, { n: 3 }) }, ME).map((m) => m.id), ['34']);
  // B names 34 as nothing (not built yet): no mark of it
  assert.deepEqual(netBodiesInBoth(nets, { 30: 'scrib' }, pa, pb, ME).map((m) => m.id), ['30']);
  // a net id in a neighbour cell (no row): s434 on 177300fd
  assert.deepEqual(netBodiesInBoth({ 3: 'mudcrab' }, { 3: 'mudcrab' }, pa, pb, ME), []);
});

test('OT3-1005: bodyTarget aims at the pinned body: its row, else its fresh received pose', { skip }, async () => {
  const { bodyTarget } = await load();
  assert.equal(typeof bodyTarget, 'function', '_realfight.mjs exports bodyTarget');
  const own = placed({ hp: 7 });
  assert.equal(bodyTarget({ mudcrab: own }, {}, 'mudcrab', PLACED_KEY, { now: NOW }), own);
  const last = { [PLACED_KEY]: { t: NOW - 300, x: -10950, y: -70980, z: 41 }, n1: { t: NOW - 100, x: 0, y: 0, z: 0 } };
  assert.deepEqual(bodyTarget({ mudcrab: spawn(1) }, last, 'mudcrab', PLACED_KEY, { now: NOW }), { x: -10950, y: -70980, z: 41, tap: true }, 'the spawn nearer: its row is not the aim');
  assert.equal(bodyTarget({ mudcrab: spawn(1) }, { [PLACED_KEY]: { t: NOW - 5000, x: 1, y: 1, z: 1 } }, 'mudcrab', PLACED_KEY, { now: NOW }), null, 'stale');
  assert.equal(bodyTarget({}, {}, 'mudcrab', 'n1', { now: NOW }), null);
});

test('OT3-1005: bodyDeadExpr is true only for the pinned body\'s own dead row', { skip }, async () => {
  const { bodyDeadExpr } = await load();
  assert.equal(typeof bodyDeadExpr, 'function', '_realfight.mjs exports bodyDeadExpr');
  const run = (expr: string, probe: Record<string, Row>) => {
    const window = { omw: { state: { actorProbe: JSON.stringify(probe) } } };
    return new Function('window', `return ${expr};`)(window) as boolean;
  };
  const placedExpr = bodyDeadExpr('mudcrab', PLACED_KEY), spawnExpr = bodyDeadExpr('mudcrab', 'n1');
  assert.equal(run(placedExpr, { mudcrab: placed({ dead: true }) }), true);
  assert.equal(run(placedExpr, { mudcrab: placed() }), false, 'alive');
  assert.equal(run(placedExpr, { mudcrab: spawn(1, { dead: true }) }), false, 'another crab\'s corpse');
  assert.equal(run(spawnExpr, { mudcrab: spawn(1, { dead: true }) }), true);
  assert.equal(run(spawnExpr, { mudcrab: spawn(2, { dead: true }) }), false);
  assert.equal(run(spawnExpr, { mudcrab: placed({ dead: true }) }), false);
  assert.equal(run(spawnExpr, {}), false);
});

test('OT3-1005: pinForBoth waits, moves both beside A\'s body when B\'s row is another, and says why it gave up', { skip }, async () => {
  const { pinForBoth, besideInCell } = await load() as Lib & { besideInCell: (c: { cell: string; x: number; y: number; z: number }, off?: number, side?: number) => { x: number; y: number; z: number } };
  assert.equal(typeof pinForBoth, 'function', '_realfight.mjs exports pinForBoth');
  const logs: string[] = [];
  const ctx = { log: (s: string) => logs.push(s), sleep: async () => {} };
  const client = (probes: () => Record<string, Row>) => {
    const cmds: string[] = [];
    return { cmds, cmd: async (s: string) => { cmds.push(s); }, eval: async () => JSON.stringify(probes()) };
  };
  // A nearest the placed crab, B nearest the shore spawn, until B is moved
  const a = client(() => ({ mudcrab: placed({ n: 2 }) }));
  const b = client(() => ({ mudcrab: b.cmds.length ? placed({ n: 2 }) : spawn(1, { n: 2 }) }));
  const m = await pinForBoth(ctx, a, b, 'mudcrab', { timeoutMs: 60_000, moveAfterMs: 0, offB: 300 });
  assert.equal(m.key, PLACED_KEY);
  assert.equal(m.moves, 1);
  const c = { cell: '-2,-9', x: -11000, y: -71000, z: 40 };
  const sa = besideInCell(c, 60), sb = besideInCell(c, 300, 120);
  assert.deepEqual(a.cmds, [`snapto:${sa.x},${sa.y},${sa.z}`]);
  assert.deepEqual(b.cmds, [`snapto:${sb.x},${sb.y},${sb.z}`]);
  // already one body on both: no move
  const a2 = client(() => ({ mudcrab: placed({ n: 2 }) })), b2 = client(() => ({ mudcrab: placed({ n: 2 }) }));
  assert.equal((await pinForBoth(ctx, a2, b2, 'mudcrab', { moveAfterMs: 0 })).moves, 0);
  assert.deepEqual([a2.cmds, b2.cmds], [[], []]);
  // never one body: the error names both rows
  const a3 = client(() => ({ mudcrab: placed() })), b3 = client(() => ({ mudcrab: spawn(1) }));
  await assert.rejects(pinForBoth(ctx, a3, b3, 'mudcrab', { timeoutMs: 0, moveAfterMs: 1e9 }), /A's row \{"key":"1:477476".*B's row \{"key":"n1"/);
});

test('OT3-1005: s59, s51, s109 and s164 pin the body and never read the record\'s row as the mark', { skip }, () => {
  const s59 = readFileSync(S('s59-spell-forward.mjs'), 'utf8');
  assert.doesNotMatch(s59, /\(pb\[r\]\.n \?\? 1\) === 1/, 's59: the one-shot n 1 pick is gone');
  assert.match(s59, /const mark = await pinForBoth\(ctx, a, b, victim,/);
  assert.match(s59, /const deadExpr = bodyDeadExpr\(victim, mark\.key\);/);
  assert.match(s59, /bodyTarget\(pr, tap\.last, victim, mark\.key,/);
  assert.doesNotMatch(s59, /\(await probeOf\(a\)\)\[victim\] \|\| pa\[victim\]/, 's59: the record-row aim is gone');
  const s51 = readFileSync(S('s51-npc-combat.mjs'), 'utf8');
  assert.doesNotMatch(s51, /\(pp\[r\]\.n \?\? 1\) === 1/);
  assert.match(s51, /const mark = await pinForBoth\(ctx, a, b, victim,/);
  assert.match(s51, /const deadExpr = bodyDeadExpr\(victim, mark\.key\);/);
  // OT3-1473: both players land a blow before the killing ones (B first), or B is a bystander
  // whose tally OT3-1452 rightly does not count, and 'kill tally = 1 on client B' never holds.
  const opener = s51.indexOf("await b.cmd('hitn:' + victim + ':1');");
  assert.ok(opener > 0 && opener < s51.indexOf("await a.cmd('hitn:' + victim + ':1');")
    && s51.indexOf("await a.cmd('hitn:' + victim + ':1');") < s51.indexOf("await a.cmd('hitn:' + victim + ':40');"), 's51 opens with a light blow from B, then A');
  const s109 = readFileSync(S('s109-fight-wild.mjs'), 'utf8');
  assert.doesNotMatch(s109, /Object\.keys\(oa\)\.find\(\(id\) => ob\[id\] === oa\[id\]\)/, 's109: the first shared net id is gone');
  assert.match(s109, /marks = netBodiesInBoth\(oa, ob, pa, pb,/);
  assert.match(s109, /const deadExpr = bodyDeadExpr\(victim, key\);/);
  assert.match(s109, /bodyTarget\(pr, tap\.last, victim, key,/);
  assert.doesNotMatch(s109, /probeRec\(c, victim\)/);
  const s164 = readFileSync(S('s164-real-melee-kill.mjs'), 'utf8');
  assert.match(s164, /marks = netBodiesInBoth\(await netObjs\(a\), await netObjs\(b\), pa, pb,/);
  assert.match(s164, /const deadExpr = bodyDeadExpr\(victim, key\);/);
  assert.match(s164, /bodyTarget\(pr, tap\.last, victim, key,/);
  assert.doesNotMatch(s164, /probeOf\(a, victim\)/, 's164: the record-row aim is gone');
  for (const f of FILES) assert.doesNotMatch(readFileSync(S(f), 'utf8'), /\[\$\{JSON\.stringify\(victim\)\}\]\|\|\{\}\)\.dead === true\)`/, `${f}: no by-record dead check`);
});
