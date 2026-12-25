// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-275: the peer key (overlay projection) vs the viewer key (all facts), the per-cell /
// per-region phase budget, its metrics, forgetting offline characters, the soak's synthetic
// facts, and the key-distribution simulation (phasesim.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { PhaseIndex, peerKeyOf, phaseKeyOf, viewerKeyOf, overlayOf, setFact, type CellFacts, type Fact, type PhaseMember } from '../src/phase/facts';
import { PhaseBudget, DEFAULT_PHASE_CAPS, rankOfOverlay, type Demand, type PhaseCaps, type PhaseRank } from '../src/phase/budget';
import { soakFactsSource, soakVariant, disabledRefsByCell } from '../src/phase/soakfacts';
import { PhaseStreamState, MAX_TAG_SET_ID } from '../src/phase/stream';
import { metrics, renderMetrics, resetMetrics } from '../src/metrics';
import { cellsVisible } from '../src/core/movement';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { buildModel, loadTables, simulate, phasedExteriors, type RefTable } from './phasesim';

const PEER_PASS = 'peer-secret-1';
/** Rules 1-3 are pinned with tiny caps and no reserve; rule 4 has its own tests. */
const CAPS: PhaseCaps = { ...DEFAULT_PHASE_CAPS, reservePerCell: 0, reservePerRegion: 0 };
const lock = (level: number): Fact => ({ t: 'lock', level });

// ------------------------------------------------------------------ peer key vs viewer key

test('keys: facts the peer cannot show split the viewer key, never the peer key', () => {
  const a: CellFacts = { 'c:1:0': { t: 'dead' } };
  const b: CellFacts = { 'c:1:0': { t: 'dead' }, 'c:2:0': lock(50) };
  const c: CellFacts = { 'c:1:0': { t: 'disabled' }, 'c:3:0': { t: 'invDelta', items: { gold_001: 5 } } };
  assert.notEqual(viewerKeyOf(a), viewerKeyOf(b));
  assert.notEqual(viewerKeyOf(a), viewerKeyOf(c));
  assert.equal(peerKeyOf(a, 'X'), peerKeyOf(b, 'X'), 'a lock is not a peer phase');
  assert.equal(peerKeyOf(a, 'X'), peerKeyOf(c, 'X'), 'dead and disabled project alike; invDelta is not a peer phase');
  srcMatch(peerKeyOf(a, 'X')!, /^f[0-9a-f]{16}$/);
  assert.equal(viewerKeyOf, phaseKeyOf);
});

test('keys: an empty projection is the base peer phase; no facts is base for both', () => {
  assert.equal(peerKeyOf(undefined), undefined);
  assert.equal(peerKeyOf({}), undefined);
  const onlyLocal: CellFacts = { 'c:2:0': lock(10), 'c:3:0': { t: 'invDelta', items: { x: 1 } }, 'c:4:0': { t: 'moved', cell: 'X', pos: [1, 2, 3], rot: [0, 0, 0] } };
  assert.notEqual(viewerKeyOf(onlyLocal), undefined);
  assert.equal(peerKeyOf(onlyLocal, 'X'), undefined, 'lock / invDelta / moved within the cell: base on the peer');
});

test('keys: a ref moved to another cell is hidden in its origin on the peer too', () => {
  const f: CellFacts = { 'c:4:0': { t: 'moved', cell: 'Balmora', pos: [0, 0, 0], rot: [0, 0, 0] } };
  assert.deepEqual(overlayOf(f, 'X'), { disabled: ['c:4:0'] });
  assert.equal(peerKeyOf(f, 'X'), peerKeyOf({ 'c:4:0': { t: 'disabled' } }, 'X'));
  assert.deepEqual(overlayOf(f), {}, 'without a cell (legacy callers) nothing changes');
});

function memFacts(): { set: (c: string, cell: string, r: string, f: Fact) => void; get: (c: string) => Record<string, CellFacts> | undefined } {
  const docs = new Map<string, { facts?: Record<string, CellFacts> }>();
  const store = {
    update: (k: string, fn: (d: { facts?: Record<string, CellFacts> }) => void) => { let d = docs.get(k); if (!d) docs.set(k, (d = {})); fn(d); },
    getCached: (k: string) => docs.get(k),
  };
  return { set: (c, cell, r, f) => { setFact(store as never, c, cell, r, f); }, get: (c) => docs.get(c)?.facts };
}

function harness(caps: Partial<PhaseCaps> = {}, regionOf: (ck: string) => string = () => 'world') {
  const s = memFacts();
  const members: PhaseMember[] = [];
  let now = 1_000;
  const budget = new PhaseBudget({ ...CAPS, ...caps }, { regionOf, now: () => now });
  const idx = new PhaseIndex({ facts: s.get, members: () => members, visible: cellsVisible }, budget);
  return { s, members, idx, budget, tick: (ms: number) => { now += ms; } };
}

test('index: characters with the same projection share one peer phase; viewer keys stay apart', () => {
  const h = harness();
  h.s.set('a', 'X', 'c:1:0', { t: 'dead' });
  h.s.set('b', 'X', 'c:1:0', { t: 'dead' });
  h.s.set('b', 'X', 'c:2:0', lock(30));
  h.s.set('c', 'X', 'c:2:0', lock(30)); // only a lock: base on the peer
  h.members.push({ id: 1, charId: 'a', cellKey: 'X' }, { id: 2, charId: 'b', cellKey: 'X' }, { id: 3, charId: 'c', cellKey: 'X' });
  assert.deepEqual([...h.idx.reconcile()], ['X']);
  assert.equal(h.idx.keyOf('a', 'X'), h.idx.keyOf('b', 'X'));
  assert.notEqual(h.idx.viewerKeyOf('a', 'X'), h.idx.viewerKeyOf('b', 'X'));
  assert.equal(h.idx.keyOf('c', 'X'), undefined);
  assert.notEqual(h.idx.viewerKeyOf('c', 'X'), undefined);
  assert.deepEqual(Object.keys(h.idx.overlays('X')!), [h.idx.keyOf('a', 'X')], 'one peer phase, not three');
});

test('index: no facts anywhere = no demand, no overlays, every key base', () => {
  const h = harness();
  h.members.push({ id: 1, charId: 'a', cellKey: 'X' }, { id: 9, charId: 'peer', cellKey: 'X', system: true });
  assert.equal(h.idx.reconcile().size, 0);
  assert.equal(h.idx.overlays('X'), undefined);
  assert.equal(h.idx.keyOf('a', 'X'), undefined);
  assert.equal(h.idx.maxFactsPerCharacter, 0);
});

test('index: reconcile forgets characters who left (memory follows the roster)', () => {
  const h = harness();
  for (const c of ['a', 'b', 'c']) { h.s.set(c, 'X', `c:${c.charCodeAt(0)}:0`, { t: 'dead' }); h.members.push({ id: c.charCodeAt(0), charId: c, cellKey: 'X' }); }
  h.idx.reconcile();
  assert.equal(h.idx.cachedCharacters, 3);
  h.members.splice(0, 2); // a and b log off
  h.idx.reconcile();
  assert.equal(h.idx.cachedCharacters, 1);
  assert.deepEqual(Object.keys(h.idx.overlays('X')!), [h.idx.keyOf('c', 'X')], 'their phases released at once');
});

// ------------------------------------------------------------------ the budget itself

const D = (near: number, online = near): Demand => ({ near, online });
const demandOf = (rows: [string, string, Demand][]): Map<string, Map<string, Demand>> => {
  const m = new Map<string, Map<string, Demand>>();
  for (const [c, k, d] of rows) { if (!m.has(c)) m.set(c, new Map()); m.get(c)!.set(k, d); }
  return m;
};

test('budget: per-cell cap admits the most-populated first, caps the rest, counts and logs it', () => {
  resetMetrics();
  const b = new PhaseBudget({ ...CAPS, perCell: 2 }, { regionOf: () => 'r', now: () => 0 });
  const changed = b.reconcile(demandOf([['X', 'k1', D(1)], ['X', 'k2', D(3)], ['X', 'k3', D(2)]]));
  assert.deepEqual([...changed], ['X']);
  assert.deepEqual(b.activeKeys('X'), ['k2', 'k3']);
  assert.equal(b.isCapped('X', 'k1'), true);
  assert.equal(b.cappedTotal, 1);
  srcMatch(renderMetrics(), /^omwmp_phase_capped_total 1$/m);
  assert.deepEqual(b.stats(['r']), [{ region: 'r', active: 2, maxPerCell: 2, maxDemandPerCell: 3, overAlert: 0, cappedPlayers: 1 }]);
  // OT3-400: the staff /phases list
  assert.deepEqual(b.cappedList(5_000), [{ cellKey: 'X', region: 'r', key: 'k1', near: 1, waitedMs: 5_000 }]);
});

test('budget: stable -- same demand twice changes nothing, and a bigger newcomer never evicts', () => {
  const b = new PhaseBudget({ ...CAPS, perCell: 1 }, { regionOf: () => 'r', now: () => 0 });
  b.reconcile(demandOf([['X', 'small', D(1)]]));
  assert.equal(b.reconcile(demandOf([['X', 'small', D(1)]])).size, 0);
  const capped = b.cappedTotal;
  for (let i = 0; i < 10; i++) assert.equal(b.reconcile(demandOf([['X', 'small', D(1)], ['X', 'big', D(9)]])).size, 0);
  assert.deepEqual(b.activeKeys('X'), ['small']);
  assert.equal(b.cappedTotal, capped + 1, 'capped once, not once per pass');
});

test('budget: release on logoff re-admits the waiter at once; ties go to the longest waiting', () => {
  let now = 0;
  const b = new PhaseBudget({ ...CAPS, perCell: 1 }, { regionOf: () => 'r', now: () => now });
  b.reconcile(demandOf([['X', 'a', D(1)]]));
  now = 10; b.reconcile(demandOf([['X', 'a', D(1)], ['X', 'z', D(1)]]));   // z waits since 10
  now = 20; b.reconcile(demandOf([['X', 'a', D(1)], ['X', 'z', D(1)], ['X', 'b', D(1)]])); // b since 20
  assert.deepEqual(b.activeKeys('X'), ['a']);
  now = 30;
  const changed = b.reconcile(demandOf([['X', 'z', D(1)], ['X', 'b', D(1)]])); // a's holder logged off
  assert.deepEqual([...changed], ['X']);
  assert.deepEqual(b.activeKeys('X'), ['z'], 'z waited longer than b (lexically later, still first)');
  assert.equal(b.isCapped('X', 'b'), true);
});

test('budget: holders online elsewhere keep the slot for the grace; a waiter takes an idle slot early', () => {
  let now = 0;
  const b = new PhaseBudget({ ...CAPS, perCell: 1, releaseGraceMs: 30_000 }, { regionOf: () => 'r', now: () => now });
  b.reconcile(demandOf([['X', 'a', D(1)]]));
  now = 1_000; assert.equal(b.reconcile(demandOf([['X', 'a', D(0, 1)]])).size, 0, 'walked off: kept (no re-send per border crossing)');
  now = 2_000; assert.equal(b.reconcile(demandOf([['X', 'a', D(1)]])).size, 0, 'back: still admitted, nothing to do');
  now = 3_000; b.reconcile(demandOf([['X', 'a', D(0, 1)]]));
  now = 32_999; assert.equal(b.reconcile(demandOf([['X', 'a', D(0, 1)]])).size, 0);
  now = 33_000; assert.deepEqual([...b.reconcile(demandOf([['X', 'a', D(0, 1)]]))], ['X'], 'released after the grace');
  // Idle slot + a waiter: the waiter gets it without waiting out the grace.
  b.reconcile(demandOf([['X', 'a', D(1)]]));
  now = 40_000; b.reconcile(demandOf([['X', 'a', D(0, 1)], ['X', 'w', D(1)]]));
  assert.deepEqual(b.activeKeys('X'), ['w']);
  assert.equal(b.cappedTotal, 0, 'nobody near was downgraded, so nothing was capped');
});

test('budget: the region cap counts distinct keys across cells and frees a bit only when the last cell lets go', () => {
  const b = new PhaseBudget({ ...CAPS, perCell: 8, perRegion: 3 }, { regionOf: (c) => (c.startsWith('w') ? 'west' : 'east'), now: () => 0 });
  b.reconcile(demandOf([['w1', 'k1', D(1)], ['w1', 'k2', D(1)], ['w2', 'k3', D(2)], ['w2', 'k1', D(1)], ['w3', 'k4', D(1)], ['e1', 'k9', D(1)]]));
  // k1 in two cells is ONE engine bit: west holds k1 k2 k3 (k3 first: most players), k4 capped.
  assert.deepEqual(b.activeKeys('w1'), ['k1', 'k2']);
  assert.deepEqual(b.activeKeys('w2'), ['k1', 'k3']);
  assert.deepEqual(b.activeKeys('w3'), []);
  assert.deepEqual(b.activeKeys('e1'), ['k9'], 'another region has its own bits');
  const west = b.stats(['west', 'east']).find((s) => s.region === 'west')!;
  assert.equal(west.active, 3);
  assert.equal(west.cappedPlayers, 1);
  // w1 lets go of k1 but w2 still holds it: no bit freed, k4 still waits.
  b.reconcile(demandOf([['w1', 'k2', D(1)], ['w2', 'k3', D(2)], ['w2', 'k1', D(1)], ['w3', 'k4', D(1)], ['e1', 'k9', D(1)]]));
  assert.deepEqual(b.activeKeys('w3'), []);
  // k2 goes: a bit frees, k4 is admitted.
  b.reconcile(demandOf([['w2', 'k3', D(2)], ['w2', 'k1', D(1)], ['w3', 'k4', D(1)], ['e1', 'k9', D(1)]]));
  assert.deepEqual(b.activeKeys('w3'), ['k4']);
});

// OT3-1063 finding 340: a waiter blocked by the REGION cap first gave up a cell-mate's idle slot
// (inside its grace) and was then refused anyway, so that slot was dropped for nothing: the cell
// was re-sent to the peer and the friend's overlay there vanished, on every walk-off.
test('budget: an idle slot is never given up for a waiter the region cap still refuses', () => {
  let now = 0;
  const b = new PhaseBudget({ ...CAPS, perCell: 1, perRegion: 2, releaseGraceMs: 30_000 }, { regionOf: () => 'r', now: () => now });
  // k2 is held in B and in C (one engine bit), k1 in A: the region's 2 bits are taken.
  b.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(1)], ['C', 'k2', D(1)]]));
  assert.deepEqual([b.activeKeys('A'), b.activeKeys('B'), b.activeKeys('C')], [['k1'], ['k2'], ['k2']]);
  now = 1_000; // k2's friend in B walks off (online, inside the grace); a newcomer k3 arrives in B
  const changed = b.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(0, 1)], ['C', 'k2', D(1)], ['B', 'k3', D(1)]]));
  assert.equal(b.isCapped('B', 'k3'), true, 'k3 waits: releasing B\'s k2 frees no region bit');
  assert.deepEqual(b.activeKeys('B'), ['k2'], 'k2 keeps its slot in B: giving it up admitted nobody');
  assert.equal(changed.has('B'), false, 'nothing re-sent to the peer');
});

// OT3-1063 finding 341: a key idle in EVERY cell that holds it (its holder walked off a cell
// border, where cellsVisible admits the key in two or three cells) was never a region victim:
// only a key held by one cell was. A newcomer in a full region waited out the whole grace
// (30 s), simulated as base on the peer (invisible obstacles, attacks from unseen NPCs).
test('budget: a key idle in all of its cells is given up for a region waiter', () => {
  let now = 0;
  const b = new PhaseBudget({ ...CAPS, perCell: 4, perRegion: 2, releaseGraceMs: 30_000 }, { regionOf: () => 'r', now: () => now });
  b.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(1)], ['C', 'k2', D(1)]]));
  now = 1_000; // k2's holder walks away from B and C (online elsewhere); k3 arrives in A
  const changed = b.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(0, 1)], ['C', 'k2', D(0, 1)], ['A', 'k3', D(1)]]));
  assert.equal(b.isCapped('A', 'k3'), false, 'k3 is admitted at once');
  assert.deepEqual([b.activeKeys('A'), b.activeKeys('B'), b.activeKeys('C')], [['k1', 'k3'], [], []]);
  assert.equal(b.hasRoom('A'), false);
  assert.deepEqual([...changed].sort(), ['A', 'B', 'C']);
  // A key still near in one cell is never given up (it frees no bit).
  now = 2_000;
  const b2 = new PhaseBudget({ ...CAPS, perCell: 4, perRegion: 2, releaseGraceMs: 30_000 }, { regionOf: () => 'r', now: () => now });
  b2.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(1)], ['C', 'k2', D(1)]]));
  b2.reconcile(demandOf([['A', 'k1', D(1)], ['B', 'k2', D(0, 1)], ['C', 'k2', D(1)], ['A', 'k3', D(1)]]));
  assert.equal(b2.isCapped('A', 'k3'), true);
  assert.deepEqual(b2.activeKeys('B'), ['k2'], 'nothing given up for nothing');
});

test('budget: the alert fires once per crossing and is a gauge an operator can alert on', () => {
  const b = new PhaseBudget({ ...CAPS, perCell: 2, alertPerCell: 2 }, { regionOf: () => 'r', now: () => 0 });
  b.reconcile(demandOf([['X', 'a', D(1)], ['X', 'b', D(1)]]));
  assert.equal(b.stats(['r'])[0]!.overAlert, 0);
  b.reconcile(demandOf([['X', 'a', D(1)], ['X', 'b', D(1)], ['X', 'c', D(1)]]));
  assert.equal(b.stats(['r'])[0]!.overAlert, 1, 'demand (admitted + capped) counts, not just admitted');
  b.reconcile(demandOf([['X', 'a', D(1)]]));
  assert.equal(b.stats(['r'])[0]!.overAlert, 0);
});

test('index + budget: a capped character keeps their viewer key but is base on the peer, and comes back', () => {
  const h = harness({ perCell: 1 });
  h.s.set('a', 'X', 'c:1:0', { t: 'dead' });
  h.s.set('b', 'X', 'c:2:0', { t: 'dead' });
  h.members.push({ id: 1, charId: 'a', cellKey: 'X' });
  h.idx.reconcile();
  h.members.push({ id: 2, charId: 'b', cellKey: 'X' });
  assert.equal(h.idx.reconcile().size, 0, 'b capped: the cell the peer holds is unchanged');
  assert.notEqual(h.idx.keyOf('a', 'X'), undefined);
  assert.equal(h.idx.keyOf('b', 'X'), undefined, 'peer: base');
  assert.notEqual(h.idx.wantedKeyOf('b', 'X'), undefined);
  assert.notEqual(h.idx.viewerKeyOf('b', 'X'), undefined, 'screen: still their own view');
  assert.deepEqual(Object.keys(h.idx.overlays('X')!), [h.idx.keyOf('a', 'X')]);
  h.members.splice(0, 1); // a leaves
  assert.deepEqual([...h.idx.reconcile()], ['X']);
  assert.equal(h.idx.keyOf('b', 'X'), h.idx.wantedKeyOf('b', 'X'));
  assert.equal(h.idx.maxFactsPerCharacter, 1);
});

// ------------------------------------------------------------------ stream wraps are counted

test('stream: a tag-set id wrap is counted on the metric', () => {
  resetMetrics();
  const s = new PhaseStreamState();
  // Every id in use at once, then a state that shares no set with it: nothing older to reuse.
  const all = (from: number) => Object.fromEntries(Array.from({ length: MAX_TAG_SET_ID }, (_, i) => [`c:${i}:0`, [`k${from + i}`]]));
  s.peerState('X', all(0));
  assert.equal(s.idWraps, 0);
  s.peerState('X', all(1000));
  assert.equal(s.idWraps, 1);
  srcMatch(renderMetrics(), /^omwmp_phase_tagset_id_wraps_total 1$/m);
  void metrics;
});

// OT3-1063 finding 512: in a crowd every arrival changes every tagged ref's set (the newcomer's key
// joins them all), so 24 worlds used up the 255 ids within ten arrivals and the ids restarted at 1:
// batches the peer had already built then named another set, one phase's actors sent to another.
test('stream: finding 512: in a crowd that comes and goes an id never changes meaning while batches of the last states are in flight', () => {
  const s = new PhaseStreamState();
  const live: string[] = [];
  const meant: Map<number, string>[] = []; // the last states' id -> set
  let bad = 0;
  for (let n = 0; n < 400; n++) {
    live.push(`k${n}`);
    if (live.length > 24) live.shift();
    // Each character killed a different local: that ref is present in every world but theirs.
    const refs = Object.fromEntries(live.map((k) => [`c:${k}:0`, ['base', ...live.filter((o) => o !== k)]]));
    const { sets } = s.peerState('X', refs)!;
    const now = new Map(Object.entries(sets).map(([set, id]) => [id, set]));
    for (const [id, set] of now) if (meant.some((m) => m.has(id) && m.get(id) !== set)) bad++;
    for (const id of now.keys()) assert.ok(id >= 1 && id <= MAX_TAG_SET_ID);
    meant.push(now);
    if (meant.length > 5) meant.shift();
  }
  assert.equal(bad, 0, 'ids handed to another set within five states');
  assert.equal(s.idWraps, 0);
});

// ------------------------------------------------------------------ soak facts

test('soak facts: one synthetic disabled fact in the current cell, real facts kept, nothing written', () => {
  const table = { 'seyda neen, x': { 'c:5:0': { ops: ['disable'] }, 'c:6:0': { ops: ['additem'] }, 'c:7:0': { ops: ['kill'] } } };
  assert.deepEqual(disabledRefsByCell(table).get('seyda neen, x'), ['c:5:0', 'c:7:0']);
  const src = soakFactsSource(3, (c) => (c === 'nowhere' ? undefined : 'Seyda Neen, X'), () => undefined);
  const real = { Other: { 'c:1:0': { t: 'dead' } as Fact } };
  const out = src('char1', real)!;
  assert.deepEqual(out['Other'], real['Other']);
  const [ref, fact] = Object.entries(out['Seyda Neen, X']!)[0]!;
  assert.deepEqual(fact, { t: 'disabled' });
  assert.equal(ref, `c:${16_000_000 + soakVariant('char1', 3)}:0`, 'no table: a placeholder ref');
  assert.deepEqual(src('char1', real), out, 'deterministic');
  assert.ok(src('x', undefined)?.['Seyda Neen, X'], 'a character with no facts gets one too');
  assert.equal(src('nowhere', real), real, 'offline / no cell: untouched');
  assert.deepEqual(Object.keys(real), ['Other'], 'the real facts object is not mutated');
});

// OT3-1063 finding 510: strangers' kills give each of them a world of their own; those keys filled
// every slot, and a private fight or an escort (a NEW key) was refused until somebody left.
test('budget rule 4: worlds that only hide someone leave slots for quest actors and private fights', () => {
  const R = (near: number, rank: PhaseRank): Demand => ({ near, online: near, rank });
  const b = new PhaseBudget({ ...CAPS, perCell: 8, perRegion: 60, reservePerCell: 4 }, { regionOf: () => 'r', now: () => 0 });
  const d = new Map([['X', new Map<string, Demand>(Array.from({ length: 30 }, (_, i) => [`plain${String(i).padStart(2, '0')}`, R(3, 0)]))]]);
  b.reconcile(d);
  assert.equal(b.activeKeys('X').length, 4, 'strangers fill the cap less the reserve');
  assert.equal(b.hasRoom('X', 0), false);
  assert.equal(b.hasRoom('X', 1), true);
  for (let i = 0; i < 4; i++) d.get('X')!.set(`actor${i}`, R(1, 1));
  b.reconcile(d);
  assert.deepEqual(b.activeKeys('X').filter((k) => k.startsWith('actor')), ['actor0', 'actor1'], 'quest actors take half the reserve');
  assert.equal(b.hasRoom('X'), true, 'a private fight still has room');
  d.get('X')!.set('fight0', R(1, 2)); d.get('X')!.set('fight1', R(1, 2));
  b.reconcile(d);
  assert.equal(b.admittedIn('X', 'fight0') && b.admittedIn('X', 'fight1'), true);
  assert.equal(b.hasRoom('X'), false, 'the cap itself still holds');
  assert.equal(b.activeKeys('X').length, 8);
  // A fight ends: its slot does not leak to a stranger's world.
  d.get('X')!.delete('fight0');
  b.reconcile(d);
  assert.equal(b.activeKeys('X').filter((k) => k.startsWith('plain')).length, 4);
  assert.equal(b.hasRoom('X'), true);
});

test('budget rule 4: the region cap keeps its own reserve, and an idle stranger\'s slot is given up for a quest actor', () => {
  const R = (near: number, rank: PhaseRank, online = near): Demand => ({ near, online, rank });
  let now = 0;
  const b = new PhaseBudget({ ...CAPS, perCell: 8, perRegion: 6, reservePerRegion: 2 }, { regionOf: () => 'r', now: () => now });
  const d = new Map<string, Map<string, Demand>>();
  for (let i = 0; i < 10; i++) d.set(`c${i}`, new Map([[`plain${i}`, R(1, 0)]]));
  b.reconcile(d);
  assert.equal(b.stats(['r'])[0]!.active, 4, 'ten strangers over ten cells: the region keeps two slots');
  d.set('q', new Map([['actor', R(1, 1)], ['fight', R(1, 2)]]));
  b.reconcile(d);
  assert.equal(b.admittedIn('q', 'actor') && b.admittedIn('q', 'fight'), true);
  assert.equal(b.hasRoom('q'), false);
  d.set('c0', new Map([['plain0', R(0, 0, 1)]])); // walked off, still online
  now = 1000;
  d.get('q')!.set('actor2', R(1, 1));
  d.delete('c5');
  b.reconcile(d);
  assert.equal(b.admittedIn('q', 'actor2'), true, 'the idle stranger\'s slot goes to the quest actor');
  assert.equal(b.stats(['r'])[0]!.active, 6);
});

test('budget rule 4: quest actors first, strangers after: together they still leave room for a private fight', () => {
  const R = (rank: PhaseRank): Demand => ({ near: 1, online: 1, rank });
  const b = new PhaseBudget({ ...CAPS, perCell: 8, perRegion: 16, reservePerCell: 4, reservePerRegion: 8 }, { regionOf: () => 'r', now: () => 0 });
  const d = new Map<string, Map<string, Demand>>();
  for (const c of ['X', 'Y', 'Z']) d.set(c, new Map(Array.from({ length: 10 }, (_, i) => [`${c}actor${i}`, R(1)])));
  b.reconcile(d);
  for (const c of ['X', 'Y', 'Z']) for (let i = 0; i < 10; i++) d.get(c)!.set(`${c}plain${i}`, R(0));
  b.reconcile(d);
  assert.equal(b.activeKeys('X').length <= 6 && b.activeKeys('Y').length <= 6, true, 'a cell keeps two slots');
  assert.equal(b.stats(['r'])[0]!.active, 12, 'the region keeps four');
  assert.equal(b.hasRoom('X'), true);
});

test('budget rule 4: the reserve never takes more than half a cap; the rank comes from the overlay', () => {
  const b = new PhaseBudget({ ...CAPS, perCell: 4, reservePerCell: 50 }, { regionOf: () => 'r', now: () => 0 });
  b.reconcile(new Map([['X', new Map<string, Demand>(['a', 'b', 'c'].map((k) => [k, { near: 1, online: 1 }]))]]));
  assert.equal(b.activeKeys('X').length, 2);
  const one = new PhaseBudget({ ...CAPS, perCell: 1, reservePerCell: 50 }, { regionOf: () => 'r', now: () => 0 });
  assert.equal(one.hasRoom('X', 0), true, 'a cap of one still serves everybody');
  assert.equal(rankOfOverlay({}), 0);
  assert.equal(rankOfOverlay(overlayOf({ 'c:1:0': { t: 'dead' } })), 0);
  assert.equal(rankOfOverlay(overlayOf({ 'c:1:0': { t: 'dead' }, 'c:2:0': { t: 'enabled' } })), 1);
  assert.equal(rankOfOverlay(overlayOf({ 'c:2:0': { t: 'enabled' }, 'c:3:0': { t: 'forked', id: 'x' } })), 2);
});

test('soak facts: refused at boot unless allowHarnessAuth (never on a production config)', async () => {
  await assert.rejects(startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { phases: { soakVariantsPerCell: 2 } },
  }), /soakVariantsPerCell/);
  await assert.rejects(startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { phases: { maxActivePerRegion: 257 } },
  }), /maxActivePerRegion/);
});

// ------------------------------------------------------------------ wired

async function phasedServer(t: import('node:test').TestContext, phases: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, phases, ...extra },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  return { server, peer };
}

async function joinAt(t: import('node:test').TestContext, server: Awaited<ReturnType<typeof startServer>>, name: string, cellKey: string) {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew(name);
  c.sendCellChange(cellKey, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cellKey), `${name} arrived`);
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cellKey); // the arrival frame, before any fact
  return { client: c, me: server.roster.inWorld().find((p) => p.name === name)! };
}

test('wired: past maxActivePerCell a character is base on the peer, keeps their own screen, and is re-admitted', async (t) => {
  const CELL = 'Raven Rock';
  const { server, peer } = await phasedServer(t, { maxActivePerCell: 1 });
  server.world.peerHolds = (ck) => ck === CELL;
  const a = await joinAt(t, server, 'Alpha', CELL);
  const b = await joinAt(t, server, 'Bravo', CELL);
  assert.equal(server.phaseFacts.set(a.me.charId, CELL, 'c:10:0', { t: 'dead' }), true);
  const ka = server.world.playerPhaseKey!(a.me.charId, CELL)!;
  srcMatch(ka, /^f/);
  peer.inbox.events.length = 0;
  assert.equal(server.phaseFacts.set(b.me.charId, CELL, 'c:11:0', { t: 'dead' }), true);
  assert.equal(server.world.playerPhaseKey!(b.me.charId, CELL), undefined, 'capped: base on the peer');
  assert.equal(server.phases.budget!.isCapped(CELL, server.phases.wantedKeyOf(b.me.charId, CELL)!), true);
  // Their screen still hides the NPC dead for them (viewer facts are untouched by the cap).
  b.client.inbox.events.length = 0;
  b.client.sendEvent('ResyncRequest', { cellKey: CELL });
  const view = await b.client.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  assert.ok((view.value as { disabled: string[] }).disabled.includes('c:11:0'), JSON.stringify(view.value));
  srcMatch(renderMetrics(), /^omwmp_phase_capped_players\{region="world"\} 1$/m);
  srcMatch(renderMetrics(), /^omwmp_phase_active_peer_phases\{region="world"\} 1$/m);
  srcMatch(renderMetrics(), /^omwmp_phase_facts_per_character_max 1$/m);
  // Alpha's phase goes (fact cleared): Bravo is admitted, retagged, and the peer re-sent the cell.
  peer.inbox.events.length = 0;
  server.phaseFacts.clear(a.me.charId, CELL, 'c:10:0');
  const kb = server.world.playerPhaseKey!(b.me.charId, CELL)!;
  srcMatch(kb, /^f/);
  const tag = await peer.waitEvent('AvatarPhase', (v) => (v as { id: number }).id === b.me.id);
  assert.deepEqual(tag.value, { id: b.me.id, phase: kb });
  const st = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  // The NPC dead for Bravo is in the base phase only: tagged 'base', absent from Bravo's.
  assert.deepEqual((st.value as { phaseRefs?: unknown }).phaseRefs, { 'c:11:0': ['base'] });
  assert.deepEqual(server.world.phaseOverlays!(CELL), { [kb]: { disabled: ['c:11:0'] } });
});

test('wired: a lock-only character makes no peer phase but still gets their own browser view', async (t) => {
  const CELL = 'Raven Rock';
  const { server, peer } = await phasedServer(t, {});
  server.world.peerHolds = (ck) => ck === CELL;
  const a = await joinAt(t, server, 'Locky', CELL);
  peer.inbox.events.length = 0;
  peer.sendEvent('ResyncRequest', { cellKey: CELL });
  const before = JSON.stringify((await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value);
  assert.equal(server.phaseFacts.set(a.me.charId, CELL, 'c:12:0', lock(40)), true);
  assert.equal(server.world.playerPhaseKey!(a.me.charId, CELL), undefined);
  assert.equal(server.world.phaseOverlays!(CELL), undefined);
  peer.inbox.events.length = 0;
  peer.sendEvent('ResyncRequest', { cellKey: CELL });
  const after = JSON.stringify((await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value);
  assert.equal(after, before, 'the peer body is byte-identical: no bit spent');
  assert.equal(peer.inbox.events.some((e) => e.name === 'AvatarPhase'), false);
  a.client.inbox.events.length = 0;
  a.client.sendEvent('ResyncRequest', { cellKey: CELL });
  const view = await a.client.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  assert.deepEqual((view.value as { locks: Record<string, unknown> }).locks['c:12:0'], { lockLevel: 40 });
});

test('wired: soak facts phase every occupied cell without writing a fact', async (t) => {
  const { server } = await phasedServer(t, { soakVariantsPerCell: 2 }, { login: { allowHarnessAuth: true } });
  const a = await joinAt(t, server, 'Soaky', '3,4');
  // A cell change runs the reconcile (ctx.onPeerJoined).
  await a.client.waitUntil(() => server.world.playerPhaseKey!(a.me.charId, '3,4') !== undefined, 'phased');
  assert.ok(server.world.phaseOverlays!('3,4'));
  const f = server.world.viewerFacts!(a.me.charId, '3,4')!;
  assert.deepEqual(Object.values(f), [{ t: 'disabled' }], 'the browser frame gets the same synthetic fact');
});

// ------------------------------------------------------------------ the simulation

// A small synthetic table with the real one's shape: most cells have one quest ref, a few
// carry many, one script-driven hub. Always runs; the numbers are pinned by the seed.
function syntheticTable(): RefTable {
  const t: RefTable = {};
  for (let c = 0; c < 40; c++) {
    const cell = `${c * 3},0`;
    t[cell] = {};
    const refs = c < 4 ? 12 : c < 25 ? 3 : 1;
    for (let r = 0; r < refs; r++) {
      const q = `q${c % 8}`;
      t[cell]![`c:${c * 100 + r}:0`] = { id: `r${c}_${r}`, ops: r % 4 === 3 ? ['lock'] : r % 2 ? ['enable'] : ['disable'], stages: [`${q}:${10 * (1 + (r % 5))}`] };
    }
  }
  return t;
}

test('simulation: peer keys merge more than viewer keys; per-cell distinct keys stay small', () => {
  const m = buildModel(syntheticTable());
  const cells = phasedExteriors(m, 20);
  assert.equal(cells.length, 20);
  const res = [25, 50, 100].map((n) => simulate(m, n, (i) => cells[i % cells.length]!, { seed: 7, pNotStarted: 0.5 }));
  for (const r of res) {
    assert.ok(r.peerRegion <= r.viewerRegion, 'never more peer keys than viewer keys');
    assert.ok(r.peerRegion < 64);
  }
  assert.deepEqual(res.map((r) => [r.peerMaxPerCell, r.peerRegion, r.viewerMaxPerCell, r.viewerRegion]), SYNTHETIC_EXPECTED);
});
const SYNTHETIC_EXPECTED: number[][] = [[2, 15, 2, 15], [2, 22, 2, 22], [3, 37, 3, 37]];

// The retail table (generated by tools/build-phase-tables.sh; never committed). Run with
// OMW_TEST_TABLES=<dir> (or OMW_PHASE_TABLES), or in the image where ./phase-tables exists. The pinned numbers are
// the ones reported in OT3-275 and asserted only for the table they were measured on.
const RETAIL = process.env.OMW_TEST_TABLES ?? process.env.OMW_PHASE_TABLES ?? join(process.cwd(), 'phase-tables');
test('simulation: retail table, 25/50/100 players (OT3-275 numbers)', { skip: !existsSync(join(RETAIL, 'phase-refs.json')) && 'no phase tables' }, () => {
  const t = loadTables(RETAIL)!;
  const m = buildModel(t.refs, t.effects);
  const refs = Object.values(t.refs).reduce((a, c) => a + Object.keys(c).length, 0);
  const ex = phasedExteriors(m, 20);
  const all = [...m.cells.keys()];
  const rows: Record<string, number[]> = {};
  for (const correlated of [false, true]) for (const n of [25, 50, 100]) {
    const o = { seed: 1, pNotStarted: 0.5, correlated };
    const A = simulate(m, n, (i) => ex[i % ex.length]!, o);
    const B = simulate(m, n, (_i, r) => all[Math.floor(r() * all.length)]!, o);
    const C = simulate(m, n, () => '-24,19', o);
    rows[`${correlated ? 'corr' : 'indep'}${n}`] = [A.peerMaxPerCell, A.peerRegion, A.viewerRegion, B.peerMaxPerCell, B.peerRegion, B.viewerRegion, C.peerMaxPerCell];
  }
  if (refs !== 2387 || Object.keys(t.refs).length !== 519) return; // another data set: shape only
  assert.deepEqual(rows, RETAIL_EXPECTED);
});
// [OT3-209 shape: peer max/cell, peer region, viewer region | spread over all 519 cells: peer
//  max/cell, peer region, viewer region | everyone at Raven Rock (-24,19): peer keys there]
const RETAIL_EXPECTED: Record<string, number[]> = {
  indep25: [2, 16, 16, 1, 4, 7, 25], indep50: [3, 31, 31, 1, 11, 19, 50], indep100: [5, 47, 48, 2, 20, 37, 100],
  corr25: [2, 11, 11, 1, 6, 9, 4], corr50: [3, 19, 19, 1, 12, 17, 6], corr100: [3, 28, 28, 2, 25, 37, 6],
};

test('soak facts follow the re-keyed table (OT3-265: wire keys, not the scanner\'s)', () => {
  let table: Record<string, Record<string, { ops?: unknown }>> = { 'seyda neen, x': { 'c:5:0': { ops: ['disable'] } } };
  const src = soakFactsSource(1, () => 'Seyda Neen, X', () => table);
  assert.ok(src('c1', undefined)!['Seyda Neen, X']!['c:5:0'], 'before the re-key: as scanned');
  table = { 'seyda neen, x': { 'c:5:1': { ops: ['disable'] } } };
  assert.deepEqual(Object.keys(src('c1', undefined)!['Seyda Neen, X']!), ['c:5:1'], 'after: the wire key');
});

// OT3-525: a cell change recounts the mover's own demand (reconcileFor); with nothing else moved
// that is exactly the full recount: the same cells change and every key and overlay reads alike.
test('reconcileFor: after every move the budget decisions equal a full reconcile', () => {
  let seed = 3;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const cells = ['0,0', '1,0', '2,0', '4,0', 'Balmora, Guild of Mages'];
  const s = memFacts();
  const members: PhaseMember[] = [];
  for (let i = 0; i < 24; i++) {
    const charId = `c${i}`;
    // a handful of fact patterns, so keys are shared and the per-cell cap bites
    for (const cell of cells) if (rnd(3) === 0) s.set(charId, cell, `c:${rnd(3)}:0`, { t: rnd(2) ? 'dead' : 'disabled' });
    members.push({ id: i + 1, charId, cellKey: cells[rnd(cells.length)] });
  }
  let now = 0;
  const mk = () => new PhaseIndex({ facts: s.get, members: () => members, visible: cellsVisible },
    new PhaseBudget({ ...CAPS, perCell: 2, releaseGraceMs: 1000 }, { regionOf: () => 'r', now: () => now }));
  const inc = mk(), full = mk();
  inc.reconcile(); full.reconcile();
  let changedTotal = 0;
  for (let step = 0; step < 300; step++) {
    now += 400;
    const m = members[rnd(members.length)]!;
    m.cellKey = cells[rnd(cells.length)];
    const a = [...inc.reconcileFor(m)].sort().join('|'), b = [...full.reconcile()].sort().join('|');
    assert.equal(a, b, `step ${step}: changed cells`);
    if (a) changedTotal++;
    for (const cell of cells) {
      assert.equal(JSON.stringify(inc.overlays(cell) ?? null), JSON.stringify(full.overlays(cell) ?? null), `step ${step}: overlays ${cell}`);
      for (const x of members) assert.equal(inc.keyOf(x.charId, cell), full.keyOf(x.charId, cell), `step ${step}: ${x.charId} in ${cell}`);
    }
  }
  assert.ok(changedTotal > 20, `the walk admitted and released (${changedTotal} steps changed a cell)`);
});
