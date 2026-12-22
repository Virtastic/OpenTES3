// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-723: the character's view of the refs a script can Enable is mirrored into their client's
// engine (phase/viewmirror.ts; objects.lua MP_PhaseView), so an Enable under a gate the server
// cannot judge (a global, a timer, a distance) is a real change there and is reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { CellStore } from '../src/persist/cellstore';
import { MAX_CHAR_MEMBER_VARS } from '../src/core/quests';
import { MAX_MEMBER_REPLAY, memberReplay, mirrorDelta, mirrorFor, viewOf, type ViewMirrorDeps } from '../src/phase/viewmirror';
import { TestClient, tmpDataDir } from './helpers';

const deps = (targets: Record<string, string[]>, base: Record<string, Record<string, boolean>>): ViewMirrorDeps & { reads: string[] } => {
  const reads: string[] = [];
  const m = new Map(Object.entries(targets).map(([k, v]) => [k, new Set(v)]));
  return { reads, targets: () => m, baseOf: (ck) => { reads.push(ck); return base[ck]; } };
};

test('viewOf: their own fact first, then the world\'s base, then the content default; moved and dead are not mirrored', () => {
  assert.equal(viewOf({ t: 'disabled' }, true), false);
  assert.equal(viewOf({ t: 'enabled' }, false), true);
  assert.equal(viewOf(undefined, false), false);
  assert.equal(viewOf(undefined, true), true);
  assert.equal(viewOf(undefined, undefined), true);
  assert.equal(viewOf({ t: 'lock', level: 0 }, false), false, 'a lock fact says nothing about enabled');
  assert.equal(viewOf({ t: 'dead' }, false), undefined);
  assert.equal(viewOf({ t: 'moved', cell: 'x', pos: [0, 0, 0], rot: [0, 0, 0] }, false), undefined);
});

test('mirrorFor: the refs OFF in their view, per cell; a skipped cell is not read; the base is read only when needed', () => {
  const d = deps({ cave: ['g', 'h'], 'cell a': ['a1', 'a2'], 'cell b': ['b1'], near: ['n1'], chargen: ['c1'] },
    { cave: { g: false, h: true }, 'cell b': { b1: false }, near: { n1: false }, chargen: { c1: false } });
  const out = mirrorFor(d, {
    'cell a': { a1: { t: 'disabled' }, a2: { t: 'enabled' } }, // both their own: no base read
    'cell b': { b1: { t: 'enabled' } }, // their enable over a disabled base
  }, (ck) => ck === 'near' || ck === 'chargen');
  assert.deepEqual(Object.keys(out).sort(), ['cave', 'cell a']);
  assert.deepEqual(out['cave'], ['g']);
  assert.deepEqual(out['cell a'], ['a1']);
  assert.deepEqual(d.reads.sort(), ['cave'], 'only the cell with a ref and no fact of theirs');
});

test('mirrorDelta: only a mirrored ref whose view changed', () => {
  const d = deps({ cave: ['g'] }, { cave: { g: false } });
  assert.equal(mirrorDelta(d, 'cave', 'g', undefined, { t: 'enabled' }), true, 'their enable over a disabled base');
  assert.equal(mirrorDelta(d, 'cave', 'g', { t: 'enabled' }, undefined), false, 'cleared: back to the base');
  assert.equal(mirrorDelta(d, 'cave', 'g', undefined, { t: 'disabled' }), undefined, 'off already');
  assert.equal(mirrorDelta(d, 'cave', 'g', undefined, { t: 'dead' }), undefined, 'the cell state\'s business');
  assert.equal(mirrorDelta(d, 'cave', 'other', undefined, { t: 'disabled' }), undefined, 'not a ref a script enables');
  const e = deps({ hall: ['x'] }, {});
  assert.equal(mirrorDelta(e, 'hall', 'x', undefined, { t: 'disabled' }), false);
  assert.equal(mirrorDelta(e, 'hall', 'x', { t: 'disabled' }, undefined), true);
});

// OT3-794 (s716 on a8e57a07): Gavas's almalexia->enable runs while A is in the office; A's engine
// never loaded the chapel, so she stood there at the content default and the enable changed nothing.
// The mirror must read her base as the world does (no row, a self-hidden record: off), so A's engine
// hides her there first and the dialogue's Enable is a reported change.
test('OT3-794: a row-less ref whose own script hides it on a fresh journal is OFF in the mirror; an enabled fact wins', () => {
  const CH = 'mournhold temple: high chapel';
  const d = { ...deps({ [CH]: ['c:14405:1', 'c:900:1'] }, {}), baseOffByDefault: (_ck: string, rk: string) => rk === 'c:14405:1' };
  assert.deepEqual(mirrorFor(d, undefined, () => false), { [CH]: ['c:14405:1'] }, 'Almalexia is off; an ordinary target keeps the content default');
  assert.deepEqual(mirrorFor(d, { [CH]: { 'c:14405:1': { t: 'enabled' } } }, () => false), {}, 'their own enabled fact: on');
  const rowOn = { ...deps({ [CH]: ['c:14405:1'] }, { [CH]: { 'c:14405:1': true } }), baseOffByDefault: () => true };
  assert.deepEqual(mirrorFor(rowOn, undefined, () => false), {}, 'a base row wins over the default');
  assert.equal(mirrorDelta(d, CH, 'c:14405:1', undefined, { t: 'enabled' }), true, 'the enable turns her on (it was off)');
  assert.equal(mirrorDelta(deps({ [CH]: ['c:14405:1'] }, {}), CH, 'c:14405:1', undefined, { t: 'enabled' }), undefined, 'without the default it was already on: nothing sent');
});

test('CellStore.peekEnabled: the base rows without loading the cell; a load or a write is seen next time', async () => {
  const cells = new CellStore(tmpDataDir());
  try {
    assert.equal(cells.peekEnabled('cave'), undefined, 'no row');
    const doc = await cells.get('cave');
    doc.enabled = { g: false };
    cells.markDirty('cave');
    await cells.flushKey('cave');
    assert.deepEqual(cells.peekEnabled('cave'), { g: false }, 'cached: the live doc');
    assert.equal(cells.evictClean('cave'), true);
    assert.deepEqual(cells.peekEnabled('cave'), { g: false }, 'from the row');
    assert.equal(cells.getCached('cave'), undefined, 'a peek does not load the cell');
    const again = await cells.get('cave');
    again.enabled = { g: true };
    cells.markDirty('cave');
    await cells.flushKey('cave');
    cells.evictClean('cave');
    assert.deepEqual(cells.peekEnabled('cave'), { g: true }, 'the write after the load is what a peek reads');
  } finally {
    await cells.close();
  }
});

// ------------------------------------------------------------------ wired
const PEER_PASS = 'peer-secret-723';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const CAVE = "ilunibi, soul's rattle";
const GARES = 'c:470765:1';
const GARES_REF = { __refnum: { index: 470765, contentFile: 1 } };
const SHRINE = 'c:12:1'; // a shrine build a timer enables (no fact, no base row yet)
const NEAR = '1,0'; // next to where the players stand: their screen shows it
const NEAR_REF = 'c:21:1';
const ORDERS = 'info:orders:1';
const REFS = {
  [CAVE]: { 'c:470765:0': { id: 'dagoth gares', ops: ['enable'], stages: ['a2_2_6thhouse:5'] } },
  'shrine hall': { 'c:12:0': { id: 'shrine_build', ops: ['enable'], stages: [] }, 'c:13:0': { id: 'guard_x', ops: ['disable'], stages: [] } },
  [NEAR]: { 'c:21:0': { id: 'near_npc', ops: ['enable'], stages: [] } },
  'imperial prison ship': { 'c:30:0': { id: 'ship_prop', ops: ['enable'], stages: [] } },
};
const EFFECTS = {
  stages: { 'a2_2_6thhouse:5': [{ op: 'enable', cmd: 'enable', args: [], source: ORDERS, site: `${ORDERS}:3`, target: 'dagoth gares' }] },
};

// Finding 117: Therdon (the tavern) has a `change` Therdon2Script reads from the smithy.
const TAVERN = 'mournhold, the winged guar';
const THERDON = 'c:12510:1';
const MEMBER_READS = { [TAVERN]: { 'c:12510:0': ['change'] } };

type View = { full?: boolean; cells: Record<string, unknown>; members?: Record<string, Record<string, Record<string, number>>> };
const views = (c: TestClient): View[] => c.inbox.events.filter((e) => e.name === 'PhaseView').map((e) => e.value as View);

async function world(t: test.TestContext, stageEnables = true) {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ a2_2_6thhouse: { stages: [1, 5] } }));
  writeFileSync(join(dir, 'member-reads.json'), JSON.stringify(MEMBER_READS)); // finding 117
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, sharing: { stageEnables } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const baseRow = (ck: string, rk: string): boolean | undefined =>
    (server.world as unknown as { cells: { getCached(k: string): { enabled?: Record<string, boolean> } | undefined } }).cells.getCached(ck)?.enabled?.[rk];
  // The world's Startup (OT3-541): the base holds Gares, and the ref beside the players, disabled.
  peer.sendEvent('ObjectEnabled', { ref: GARES_REF, cellKey: CAVE, enabled: false, script: 'Startup' });
  peer.sendEvent('ObjectEnabled', { ref: { __refnum: { index: 21, contentFile: 1 } }, cellKey: NEAR, enabled: false, script: 'Startup' });
  await peer.waitUntil(() => baseRow(CAVE, GARES) === false && baseRow(NEAR, NEAR_REF) === false, 'Startup ran');
  const join1 = async (name: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === '0,0'), `${name} arrived`);
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  return { server, peer, join1 };
}

test('wired: at join a character\'s engine is told the refs off in their view; their own fact changes reach only them', async (t) => {
  const { server, peer, join1 } = await world(t);
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  await ann.c.waitUntil(() => views(ann.c).some((v) => v.full === true), 'Ann\'s view');
  const full = views(ann.c).find((v) => v.full === true)!;
  assert.deepEqual(full.cells[CAVE], [GARES], 'Startup\'s disable of Gares');
  assert.equal(full.cells['shrine hall'], undefined, 'no base row and no fact: the content default, nothing to send');
  assert.equal(full.cells['imperial prison ship'], undefined, 'never a chargen cell');

  // Her own stage enables Gares (OT3-676): her mirror gets him back on; Bob's does not.
  ann.c.sendEvent('JournalEntry', { questId: 'A2_2_6thHouse', index: 5 });
  await ann.c.waitUntil(() => views(ann.c).some((v) => v.full !== true && (v.cells[CAVE] as Record<string, boolean> | undefined)?.[GARES] === true),
    'Ann\'s delta: Gares on');
  // A shrine build her own world script disabled (her fact): off in her mirror.
  assert.equal(server.world.writeFact?.(ann.charId, 'shrine hall', SHRINE, { t: 'disabled' }), true);
  await ann.c.waitUntil(() => views(ann.c).some((v) => (v.cells['shrine hall'] as Record<string, boolean> | undefined)?.[SHRINE] === false),
    'Ann\'s delta: the shrine off');
  // A fact on a ref no script enables changes no mirror.
  server.world.writeFact?.(ann.charId, 'shrine hall', 'c:13:1', { t: 'disabled' });
  await settle();
  assert.equal(views(ann.c).filter((v) => (v.cells['shrine hall'] as Record<string, boolean> | undefined)?.['c:13:1'] !== undefined).length, 0);
  assert.equal(views(bob.c).filter((v) => v.full !== true).length, 0, 'Bob hears nothing of Ann\'s facts');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'PhaseView').length, 0, 'never the sim peer');

  // Her next join: her own facts over the base.
  ann.c.close();
  await ann.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Ann'), 'Ann left');
  const back = await join1('Ann', true);
  await back.c.waitUntil(() => views(back.c).some((v) => v.full === true), 'Ann\'s view again');
  const again = views(back.c).find((v) => v.full === true)!;
  assert.equal(again.cells[CAVE], undefined, 'her enabled fact: Gares stands for her');
  assert.deepEqual(again.cells['shrine hall'], [SHRINE], 'her disabled fact, only on a ref a script enables');
  const bobFull = views(bob.c).find((v) => v.full === true)!;
  assert.deepEqual(bobFull.cells[CAVE], [GARES], 'Bob still holds the base');
  assert.equal(bobFull.cells['shrine hall'], undefined, 'never another character\'s fact');
});

test('wired: a cell their screen shows is left to its cell state, and [sharing] stageEnables off sends nothing', async (t) => {
  const a = await world(t);
  const ann = await a.join1('Ann');
  await ann.c.waitUntil(() => views(ann.c).some((v) => v.full === true), 'Ann\'s view');
  // She stands in 0,0 when the view is built only if the join already placed her there; the
  // delta below is the strict case: 1,0 is next to 0,0, where she stands now.
  a.server.world.writeFact?.(ann.charId, NEAR, NEAR_REF, { t: 'enabled' });
  await settle();
  assert.equal(views(ann.c).filter((v) => v.full !== true && v.cells[NEAR] !== undefined).length, 0,
    'a visible cell gets the live fact delta, not the mirror');
  const fact = a.server.world.viewerFacts?.(ann.charId, NEAR)?.[NEAR_REF];
  assert.deepEqual(fact, { t: 'enabled' });

  const b = await world(t, false);
  const bea = await b.join1('Bea');
  b.server.world.writeFact?.(bea.charId, 'shrine hall', SHRINE, { t: 'disabled' });
  await settle();
  assert.equal(views(bea.c).length, 0, 'off: no mirror at all, as before');
});

// Finding 117 (OT3-1580): a character's own object locals reach their engine only with the cell
// they are filed under, so a client script in another cell (Therdon2Script at the smithy reads
// Therdon's `change`, filed under the tavern) read 0 after a relog: Therdon2 stayed hidden for the
// character who had sent Therdon there. The full view now carries those locals.
test('finding 117: memberReplay sends only the character\'s own locals that some script reads across cells', () => {
  const reads = (rk: string) => (rk === THERDON ? new Set(['change']) : undefined);
  const own = { [TAVERN]: { [THERDON]: { change: 1, nolore: 1 }, 'c:5:1': { change: 1 } }, 'balmora': { 'c:9:1': { x: 2 } } };
  assert.deepEqual(memberReplay(own, reads, () => false), { [TAVERN]: { [THERDON]: { change: 1 } } });
  assert.deepEqual(memberReplay(own, reads, (ck) => ck === TAVERN), {}, 'a cell they see gets its cell state instead');
  assert.deepEqual(memberReplay(undefined, reads, () => false), {});
  const many = { c: Object.fromEntries(Array.from({ length: MAX_MEMBER_REPLAY + 50 }, (_, i) => [`c:${i}:1`, { change: 1 }])) };
  const n = Object.keys(memberReplay(many, () => new Set(['change']), () => false).c ?? {}).length;
  assert.equal(n, MAX_MEMBER_REPLAY, 'bounded');
});

test('finding 1415: a long history comes back whole: as much as a character may have filed, and no object with half its memory', () => {
  const vars = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, 1]));
  const own = { ...Object.fromEntries(Array.from({ length: 499 }, (_, i) => [`cell ${i}`, { [`c:${i}:1`]: vars(8) }])), [TAVERN]: { [THERDON]: { change: 1 } } };
  const all = new Set([...Object.keys(vars(8)), 'change']);
  const got = memberReplay(own, () => all, () => false);
  assert.equal(Object.values(got).filter((c) => Object.values(c).some((v) => Object.keys(v).length < 8 && !('change' in v))).length, 0, 'cut in half');
  assert.deepEqual([Object.keys(got).length, got[TAVERN]], [500, { [THERDON]: { change: 1 } }], 'what was filed last is there too');
  assert.ok(MAX_MEMBER_REPLAY >= MAX_CHAR_MEMBER_VARS);
});

test('finding 117 wired: after a relog the full view restores Therdon\'s `change` (filed under the tavern) for its character only', async (t) => {
  const { server, join1 } = await world(t);
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  await ann.c.waitUntil(() => views(ann.c).some((v) => v.full === true), 'Ann\'s view');
  assert.equal(views(ann.c).find((v) => v.full === true)!.members, undefined, 'nothing filed yet');
  server.playerStore.update(ann.charId, (d) => { d.memberVars = { [TAVERN]: { [THERDON]: { change: 1, nolore: 1 } } }; });
  ann.c.close();
  await ann.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Ann'), 'Ann left');
  const back = await join1('Ann', true);
  await back.c.waitUntil(() => views(back.c).some((v) => v.full === true), 'Ann\'s view again');
  const full = views(back.c).find((v) => v.full === true)!;
  assert.deepEqual(full.members, { [TAVERN]: { [THERDON]: { change: 1 } } }, 'only the local a script reads across cells');
  assert.equal(views(bob.c).find((v) => v.full === true)!.members, undefined, 'never another character\'s locals');
});
