// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-273 (P11): a party in one cell shares the anchor's world; leaving restores your own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PartyPhase, GRACE_MS, partyNear, type PartyRef } from '../src/phase/partyphase';
import { PhaseIndex, peerKeyOf, type CellFacts } from '../src/phase/facts';
import { PhaseBudget, DEFAULT_PHASE_CAPS } from '../src/phase/budget';
import { PhaseCapture, type CaptureEvent } from '../src/phase/capture';
import { cellsVisible } from '../src/core/movement';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
const X = 'c:10:0';

// ------------------------------------------------------------------ unit: the resolver
function fakeWorld() {
  const players = new Map<string, Player>(); // acct -> player
  const parties: PartyRef[] = [];
  const anchors = new Map<number, string>();
  let now = 1_000_000;
  let strongholdHost: { guest: string; cell: string; host: string } | undefined;
  const add = (acct: string, cellKey = CELL): Player => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, charId: `char-${acct}`, inWorld: true, cellKey } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const pp = new PartyPhase({
    players: () => [...players.values()].filter((p) => p.inWorld),
    partyOf: (acct) => parties.find((x) => x.members.includes(acct)),
    anchorOf: (party) => anchors.get(party.id) ?? party.leader,
    online: (acct) => { const p = players.get(acct); return p?.inWorld ? p : undefined; },
    viewAs: (p, cellKey) => strongholdHost && p.accountKey === strongholdHost.guest && cellKey === strongholdHost.cell
      ? { charId: players.get(strongholdHost.host)!.charId, readOnly: true } : undefined,
    now: () => now,
  });
  return {
    pp, add, players, parties, anchors,
    tick: (ms: number) => { now += ms; },
    party: (leader: string, ...rest: string[]) => { const x = { id: parties.length + 1, leader, members: [leader, ...rest] }; parties.push(x); return x; },
    stronghold: (guest: string, cell: string, host: string) => { strongholdHost = { guest, cell, host }; },
  };
}

test('resolver: no party = own world, no shifts (byte-identical to before)', () => {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b');
  assert.deepEqual(w.pp.refresh(), []);
  assert.equal(w.pp.worldOf(a, CELL), a.charId);
  assert.equal(w.pp.worldOf(b, CELL), b.charId);
  assert.equal(w.pp.partyWorldOf(b, CELL), undefined);
  assert.equal(w.pp.worldOf({ ...a, system: true } as Player, CELL), undefined, 'the peer holds every phase');
});

test('resolver: a co-present member follows the anchor; the anchor is unaffected; leaving the party restores own', () => {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b');
  const party = w.party('a', 'b');
  const s1 = w.pp.refresh();
  assert.deepEqual(s1.map((s) => [s.player.name, s.from, s.to, s.reason]), [['b', undefined, a.charId, 'joined']]);
  assert.equal(w.pp.worldOf(b, CELL), a.charId);
  assert.equal(w.pp.worldOf(a, CELL), a.charId, 'the anchor sees their own');
  assert.equal(w.pp.worldOf(b, '5,5'), b.charId, 'a cell out of sight is not borrowed');
  assert.deepEqual(w.pp.refresh(), [], 'no change, no shift');
  // Anchor change mid-cell: the leader syncs to b.
  w.anchors.set(party.id, 'b');
  const s2 = w.pp.refresh();
  assert.deepEqual(s2.map((s) => [s.player.name, s.from, s.to, s.reason]).sort(),
    [['a', undefined, b.charId, 'anchor_changed'], ['b', a.charId, undefined, 'you_anchor']]); // a was the anchor: its world moved because the anchor did
  assert.equal(w.pp.worldOf(a, CELL), b.charId);
  assert.equal(w.pp.worldOf(b, CELL), b.charId);
  // b leaves: the party is gone, a is back in their own world at once (no grace).
  w.parties.length = 0;
  const s3 = w.pp.refresh();
  assert.deepEqual(s3.map((s) => [s.player.name, s.from, s.to, s.reason]), [['a', b.charId, undefined, 'left_party']]);
  assert.equal(w.pp.worldOf(a, CELL), a.charId);
});

test('resolver: anchor offline ends following at once', () => {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b');
  w.party('a', 'b');
  w.pp.refresh();
  (a as { inWorld: boolean }).inWorld = false;
  const s = w.pp.refresh();
  assert.deepEqual(s.map((x) => [x.player.name, x.reason]), [['b', 'anchor_offline']]);
  assert.equal(w.pp.worldOf(b, CELL), b.charId);
  assert.equal(w.pp.following, 0);
});

test('resolver: walking to a far cell and back is damped by the grace window (hysteresis)', () => {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b');
  w.party('a', 'b');
  w.pp.refresh();
  // Out of range (two cells away), back within the grace: never dropped.
  b.cellKey = '2,0';
  assert.equal(partyNear(a, b), false);
  assert.deepEqual(w.pp.refresh(), []);
  w.tick(GRACE_MS - 200);
  assert.deepEqual(w.pp.refresh(), [], 'still inside the grace');
  b.cellKey = '1,0';
  assert.deepEqual(w.pp.refresh(), [], 'came back: nothing happened');
  // Away for longer than the grace: dropped once, and rejoined once on return.
  b.cellKey = '3,0';
  w.pp.refresh();
  w.tick(GRACE_MS + 1);
  assert.deepEqual(w.pp.refresh().map((x) => x.reason), ['apart']);
  assert.equal(w.pp.worldOf(b, '3,0'), b.charId);
  b.cellKey = CELL;
  assert.deepEqual(w.pp.refresh().map((x) => x.reason), ['joined']);
  // An interior door is a hard edge: same predicate as party credit (cellsVisible).
  b.cellKey = 'Seyda Neen, Arrille\'s Tradehouse';
  assert.equal(partyNear(a, b), cellsVisible(a.cellKey, b.cellKey));
});

test('resolver: stronghold view wins inside the stronghold; the party world applies elsewhere', () => {
  const w = fakeWorld();
  w.add('a'); const b = w.add('b'); const h = w.add('h');
  w.party('a', 'b');
  w.pp.refresh();
  w.stronghold('b', CELL, 'h');
  assert.equal(w.pp.worldOf(b, CELL), h.charId, 'the host\'s copy, read-only');
  assert.equal(w.pp.worldOf(b, '1,0'), 'char-a', 'next door: the anchor\'s');
});

// OT3-525: a cell change re-derives the mover and its party only (refreshFor); with the clock
// standing still (no grace running out elsewhere) that is exactly what a full refresh does.
test('refreshFor: after every move the incremental follow state and shifts equal a full refresh', () => {
  const w = fakeWorld();
  const cells = ['0,0', '1,0', '2,0', '3,0', 'Balmora, Guild of Mages'];
  let seed = 11;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const ps = Array.from({ length: 12 }, (_, i) => w.add(`p${i}`, cells[rnd(cells.length)]));
  w.party('p0', 'p1', 'p2'); w.party('p3', 'p4'); w.party('p5', 'p6', 'p7', 'p8');
  w.anchors.set(3, 'p6');
  const full = new PartyPhase({
    players: () => [...w.players.values()].filter((p) => p.inWorld),
    partyOf: (acct) => w.parties.find((x) => x.members.includes(acct)),
    anchorOf: (party) => w.anchors.get(party.id) ?? party.leader,
    online: (acct) => { const p = w.players.get(acct); return p?.inWorld ? p : undefined; },
    now: () => 1_000_000 + elapsed,
  });
  let elapsed = 0;
  w.pp.refresh(); full.refresh();
  const shape = (ss: { player: Player; from?: string; to?: string; reason: string }[]) => ss.map((s) => `${s.player.name}:${s.from}>${s.to}:${s.reason}`).sort().join(' ');
  let shifted = 0;
  for (let step = 0; step < 300; step++) {
    if (step % 10 === 9) { // the 2 s peer pass: graces run out, the full refresh on both
      w.tick(GRACE_MS + 1); elapsed += GRACE_MS + 1;
      const x = shape(w.pp.refresh()), y = shape(full.refresh());
      assert.equal(x, y, `step ${step}: peer pass`);
      if (x) shifted++;
      continue;
    }
    if (step % 25 === 24) { // a party change (Social.partyChanged): the full refresh on both
      const party = w.parties[rnd(w.parties.length)]!;
      w.anchors.set(party.id, party.members[rnd(party.members.length)]!);
      const x = shape(w.pp.refresh()), y = shape(full.refresh());
      assert.equal(x, y, `step ${step}: anchor change`);
      if (x) shifted++;
      continue;
    }
    const m = ps[rnd(ps.length)]!;
    m.cellKey = cells[rnd(cells.length)];
    const a = shape(w.pp.refreshFor(m)), b = shape(full.refresh());
    assert.equal(a, b, `step ${step}: ${m.name} to ${m.cellKey}`);
    if (a) shifted++;
    for (const p of ps) assert.equal(w.pp.worldOf(p, p.cellKey!), full.worldOf(p, p.cellKey!), `step ${step}: ${p.name}`);
  }
  assert.ok(shifted > 10, `the walk exercised following (${shifted} shifts)`);
});

test('refreshFor: the anchor\'s move re-derives its followers; a grace window elsewhere waits for the full refresh', () => {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c'); const d = w.add('d');
  w.party('a', 'b'); w.party('c', 'd');
  w.pp.refresh();
  assert.equal(w.pp.following, 2);
  a.cellKey = '3,0'; // the anchor walks off: b keeps following through the grace
  assert.deepEqual(w.pp.refreshFor(a), []);
  d.cellKey = '3,0'; // d walks off from its anchor c
  assert.deepEqual(w.pp.refreshFor(d), []);
  w.tick(GRACE_MS + 1);
  // a moves again: its follower b is re-derived and dropped; d (another party) is not touched.
  a.cellKey = '4,0';
  assert.deepEqual(w.pp.refreshFor(a).map((s) => [s.player.name, s.reason]), [['b', 'apart']]);
  assert.equal(w.pp.worldOf(d, '3,0'), 'char-c', 'd is still in its grace until a full refresh');
  assert.deepEqual(w.pp.refresh().map((s) => [s.player.name, s.reason]), [['d', 'apart']]);
});

// ------------------------------------------------------------------ unit: budget + variants
test('budget: followers are counted under the anchor\'s key; their own key is released', () => {
  const facts = new Map<string, Record<string, CellFacts>>([
    ['char-a', { [CELL]: { 'c:1:0': { t: 'dead' } } }],
    ['char-b', { [CELL]: { 'c:2:0': { t: 'dead' } } }],
  ]);
  const w = fakeWorld();
  w.add('a'); w.add('b');
  const budget = new PhaseBudget({ ...DEFAULT_PHASE_CAPS, releaseGraceMs: 0 }, { regionOf: () => 'r', now: () => 0 });
  const idx = new PhaseIndex({
    facts: (c) => facts.get(c), members: () => w.players.values(), visible: cellsVisible,
    worldOf: (m, ck) => w.pp.worldOf(m as Player, ck),
  }, budget);
  idx.reconcile();
  const ka = peerKeyOf(facts.get('char-a')![CELL], CELL)!;
  const kb = peerKeyOf(facts.get('char-b')![CELL], CELL)!;
  assert.deepEqual(budget.activeKeys(CELL), [ka, kb].sort(), 'alone: two phases');
  w.party('a', 'b');
  w.pp.refresh();
  idx.reconcile();
  assert.deepEqual(budget.activeKeys(CELL), [ka], 'together: one phase, the anchor\'s');
  assert.deepEqual(Object.keys(idx.overlays(CELL) ?? {}), [ka]);
  // Variants are keyed by phase: the follower's phase IS the anchor's key, so it shares the
  // anchor's variants (worldstate routes by viewerPhaseKey = keyOf(worldOf(p))).
  assert.equal(idx.keyOf(w.pp.worldOf(w.players.get('b')!, CELL)!, CELL), ka);
});

// ------------------------------------------------------------------ unit: acting in the party's world
function sharing(journals: Record<string, Record<string, number>>, opts: { present?: Set<string> } = {}) {
  const w = fakeWorld();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c', '9,9');
  const pp = new PartyPhase({
    players: () => w.players.values(),
    partyOf: (acct) => w.parties.find((x) => x.members.includes(acct)),
    anchorOf: (party) => party.leader,
    online: (acct) => w.players.get(acct),
    eligible: (from, m) => partyNear(from, m) && (opts.present?.has(m.accountKey) ?? true),
    // The quest: stage 10 = "kill X". An effect applies at stage >= 10 or one step before (5).
    applies: (_ev, charId) => (journals[charId]?.['q'] ?? 0) >= 5,
  });
  w.party('a', 'b', 'c');
  return { pp, a, b, c };
}
const kill = (by: string): CaptureEvent => ({ kind: 'kill', origin: 'effect', cellKey: CELL, refKey: X, args: {}, causerCharId: by, fromId: 1, system: false });

test('sharing (a): B (post-kill) helps anchor A (fresh, on the quest) kill X: both get dead:X', () => {
  const { pp } = sharing({ 'char-a': { q: 5 }, 'char-b': { q: 20 } });
  assert.deepEqual(pp.sharers('char-b', kill('char-b')), ['char-b', 'char-a']);
  assert.deepEqual(pp.sharers('char-a', kill('char-a')), ['char-a', 'char-b'], 'B already has it: a no-op write');
});

test('sharing (d): nobody else eligible -> the causer only, never the leader by default', () => {
  const { pp } = sharing({ 'char-a': {}, 'char-b': { q: 20 } }); // a = leader, not on the quest
  assert.deepEqual(pp.sharers('char-b', kill('char-b')), ['char-b'], 'the leader is not written');
  // Not co-present (c is far) or AFK: not written either.
  const s2 = sharing({ 'char-a': { q: 5 }, 'char-b': { q: 20 }, 'char-c': { q: 5 } }, { present: new Set(['b', 'c']) });
  assert.deepEqual(s2.pp.sharers('char-b', kill('char-b')), ['char-b'], 'a is AFK, c is far away');
  // Inventory deltas are the causer's own counts.
  assert.deepEqual(sharing({ 'char-a': { q: 5 } }).pp.sharers('char-b', { ...kill('char-b'), kind: 'additem', args: { item: 'x', count: 1 } }), ['char-b']);
  // Without an event (P7 fork membership): the presence half only.
  assert.deepEqual(sharing({}).pp.sharers('char-b'), ['char-b', 'char-a']);
});

test('sharing (c): capture writes the causer\'s fact; a sharer\'s higher-ranked fact is never overwritten', () => {
  const facts: Record<string, CellFacts> = { 'char-a': {}, 'char-b': { [X]: { t: 'dead' } }, 'char-c': {} };
  const writes: string[][] = [];
  const cap = new PhaseCapture({
    isPhaseRef: () => true,
    facts: (c) => facts[c],
    writeFacts: (charIds) => { writes.push(charIds); return true; },
    sharers: (c) => [c, ...Object.keys(facts).filter((k) => k !== c)],
  });
  cap.capture({ kind: 'disable', origin: 'effect', cellKey: CELL, refKey: X, args: {}, causerCharId: 'char-a', fromId: 1, system: false });
  assert.deepEqual(writes.at(-1), ['char-a', 'char-c'], 'b keeps dead:X (outranks disabled)');
  facts['char-a'] = { [X]: { t: 'disabled' } };
  facts['char-c'] = { [X]: { t: 'enabled' } };
  cap.capture({ kind: 'enable', origin: 'effect', cellKey: CELL, refKey: X, args: {}, causerCharId: 'char-a', fromId: 1, system: false });
  assert.deepEqual(writes.at(-1), ['char-a'], 'a clear only clears the same fact on a sharer');
});

// ------------------------------------------------------------------ wired: the acceptance cases
const PEER_PASS = 'peer-secret-1';
type Body = { enabled: string[]; disabled: string[] };

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, me, charId: me.charId };
  };
  return { server, join };
}
async function cellBody(c: TestClient): Promise<Body> {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: CELL });
  return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as Body;
}
const settle = () => new Promise((r) => setTimeout(r, 200));
const xEnabled = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ObjectEnabled'
  && (e.value as { ref: { __refnum: { index: number } } }).ref.__refnum.index === 10).map((e) => (e.value as { enabled: boolean }).enabled);

test('wired: mixed party, A leading sees X alive, B leading sees X gone; leaving restores own via deltas', async (t) => {
  const { server, join } = await world(t);
  const A = await join('Avis'); // fresh
  const B = await join('Brannoc'); // post-kill
  assert.equal(server.phaseFacts.set(B.charId, CELL, X, { t: 'dead' }), true);
  await settle();
  assert.ok((await cellBody(B.c)).disabled.includes(X), 'alone, B sees no X');
  assert.ok(!(await cellBody(A.c)).disabled.includes(X), 'alone, A sees X');

  // A invites, B accepts: A leads (anchor). B follows A: X comes back for B, live, no reload.
  A.c.inbox.events.length = B.c.inbox.events.length = 0;
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  const shift = await B.c.waitEvent('PhaseShift');
  assert.equal((shift.value as { viewing: string }).viewing, 'party');
  await B.c.waitUntil(() => xEnabled(B.c).includes(true), 'X shown to B');
  assert.ok(!B.c.inbox.events.some((e) => e.name === 'CellSnapshotReplace'), 'a small diff is deltas, not a snapshot');
  assert.ok(!(await cellBody(B.c)).disabled.includes(X), 'A leading: B sees X alive');
  assert.ok(!(await cellBody(A.c)).disabled.includes(X), 'A leading: A sees X alive');
  assert.equal(server.partyPhase.worldOf(A.me, CELL), A.charId, 'the anchor is unaffected');

  // Lead passes to B: A follows B and loses X; B is back in their own world.
  A.c.inbox.events.length = B.c.inbox.events.length = 0;
  assert.equal(server.social.partyLead(A.me, B.me.accountKey), 'ok');
  await A.c.waitUntil(() => xEnabled(A.c).includes(false), 'X hidden for A');
  assert.ok((await cellBody(A.c)).disabled.includes(X), 'B leading: A sees X gone');
  assert.ok((await cellBody(B.c)).disabled.includes(X), 'B leading: B sees X gone');

  // A's own facts were never touched by following.
  assert.equal(server.world.viewerFacts?.(A.charId, CELL), undefined);
  assert.deepEqual(server.world.viewerFacts?.(B.charId, CELL), { [X]: { t: 'dead' } });

  // A leaves: own world again within the event sequence (well inside 2 s), by deltas.
  A.c.inbox.events.length = 0;
  const t0 = Date.now();
  assert.equal(server.social.partyLeave(A.me.accountKey), 'ok');
  await A.c.waitUntil(() => xEnabled(A.c).includes(true), 'X back for A');
  assert.ok(Date.now() - t0 < 2000);
  assert.equal((A.c.inbox.events.find((e) => e.name === 'PhaseShift')?.value as { viewing: string }).viewing, 'own');
  assert.ok(!A.c.inbox.events.some((e) => e.name === 'CellSnapshotReplace'));
  assert.ok(!(await cellBody(A.c)).disabled.includes(X), 'A sees their own world (X alive)');
});

test('wired: avatar tag, stream groups and refusals follow the effective world', async (t) => {
  const { server, join } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  assert.equal(server.phaseFacts.set(A.charId, CELL, 'c:20:0', { t: 'dead' }), true);
  await settle();
  const ka = server.phases.keyOf(A.charId, CELL);
  assert.ok(ka);
  assert.equal(server.world.avatarPhaseKey(B.me, CELL), 'base', 'alone: base (OT3-801: tagged base, never untagged)');
  // The peer holds X only in A's phase.
  server.world.phaseStream.peerState(CELL, { [X]: [ka!] });
  assert.equal(server.world.refPresentFor(B.me, CELL, X), false, 'alone: X is not in B\'s phase');
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitEvent('PhaseShift');
  assert.equal(server.world.avatarPhaseKey(B.me, CELL), ka, 'following: tagged with A\'s key');
  assert.equal(server.world.refPresentFor(B.me, CELL, X), true, 'following: X is in B\'s phase');
  assert.equal(server.world.phaseRefused(B.me, 'Test', CELL, X), false);
  assert.equal(server.social.partyLeave(B.me.accountKey), 'ok');
  assert.equal(server.world.refPresentFor(B.me, CELL, X), false, 'left: own phase again');
});

test('wired: a large diff falls back to one per-viewer CellSnapshotReplace; PhaseShift names the anchor', async (t) => {
  const { server, join } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  for (let i = 0; i < 60; i++) assert.equal(server.phaseFacts.set(B.charId, CELL, `c:${100 + i}:0`, { t: 'disabled' }), true);
  await settle();
  B.c.inbox.events.length = 0;
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  const shift = (await B.c.waitEvent('PhaseShift')).value as { reason: string; anchorName: string; youAnchor: boolean };
  assert.equal(shift.reason, 'joined');
  assert.equal(shift.youAnchor, false);
  assert.ok(shift.anchorName);
  const snap = (await B.c.waitEvent('CellSnapshotReplace')).value as Body;
  assert.ok(!snap.disabled.includes('c:100:0'), 'the frame is built for the anchor\'s world');
  assert.equal(B.c.inbox.events.filter((e) => e.name === 'ObjectEnabled').length, 0, 'no per-ref flood');
  assert.equal(B.c.inbox.events.filter((e) => e.name === 'CellSnapshotReplace').length, 0, 'only the one frame (taken above)');
});

// OT3-531 / s208 (sweeps 2 and 3, 2026-11-16): "A, following B, no longer sees X" timed out although the
// server log showed the anchor_changed shift and A's client applied ObjectEnabled false for X.
// This pins the whole server half of that scenario against a sim peer and the OT3-452 shared cell
// base (59d3d787), in the scenario's order: B's private kill, B follows A (B's key goes idle and is
// released on the peer), then A follows B (the key is admitted again). A must get the hide, its
// cell state must be built for B's world (never the shared base: A has no facts of its own), and
// the peer's base stream of X must stop reaching A while it still reaches a base bystander.
// All of this holds: the cause was client-side (scripts/mp/ghosts.lua, an orphaned ghost copy of X).
test('wired (s208): following the anchor after a released key: hide, per-viewer cell, no base stream of X', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, me, charId: me.charId };
  };
  // The peer's tag-set ids for the cell, as of its latest cell state.
  const peerSets = async (): Promise<Record<string, number> | undefined> => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey: CELL });
    await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle();
    const ev = peer.inbox.events.find((e) => e.name === 'ActorPhaseSets');
    return ev ? (ev.value as { sets: Record<string, number> }).sets : undefined;
  };
  const xIndex = 10;
  const xPose = { ref: { index: xIndex, contentFile: 0 }, pose: { x: 4100, y: 4100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } };
  const gotX = (c: TestClient) => c.inbox.actorBatches.some((b) => b.batch.entries.some((e) => e.ref.index === xIndex));
  assert.equal(server.world.shareCellBase, true, 'the shared base is on, as in production');

  const C = await join('Cyra');    // a base bystander, warms the shared base of the cell
  const A = await join('Avis');    // fresh
  const B = await join('Brannoc'); // B's private kill: dead:X
  assert.equal(server.phaseFacts.set(B.charId, CELL, X, { t: 'dead' }), true);
  await settle();
  const keyB = server.phases.keyOf(B.charId, CELL)!;
  assert.ok(keyB);
  assert.deepEqual(await peerSets(), { base: 1 }, 'the peer streams X in base only');

  // 1. A leads: B follows A. Nobody demands B's key any more: released on the peer.
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitUntil(() => xEnabled(B.c).includes(true), 'X shown to B');
  assert.equal(server.phases.budget!.admittedIn(CELL, keyB), false, 'B\'s key released while B follows A');
  const idle = await peerSets();
  assert.ok(idle === undefined || Object.keys(idle).length === 0, `the peer holds no phase of the cell: ${JSON.stringify(idle)}`);
  assert.equal(server.roster.interest.isPhaseTracked(CELL), false, 'and the stream is untagged');

  // 2. The leader syncs the party to B: A follows B, the key comes back.
  A.c.inbox.events.length = 0;
  assert.equal(server.social.partySync(A.me, B.me.accountKey), 'ok');
  await A.c.waitUntil(() => xEnabled(A.c).includes(false), 'X hidden for A');
  assert.ok(!A.c.inbox.events.some((e) => e.name === 'CellSnapshotReplace'), 'one ref: deltas');
  assert.equal(server.world.avatarPhaseKey(A.me, CELL), keyB, 'A\'s avatar is tagged with B\'s key');
  assert.equal(server.phases.budget!.admittedIn(CELL, keyB), true);
  const sets = await peerSets();
  assert.deepEqual(sets, { base: 1 }, 'the peer streams X in base only again');
  // A's cell state is B's world, not the cell's shared base (A has nothing of their own here).
  assert.ok((await cellBody(A.c)).disabled.includes(X), 'A\'s cell state hides X');
  assert.ok(!(await cellBody(C.c)).disabled.includes(X), 'the bystander\'s (shared base) shows X');
  assert.ok((await cellBody(A.c)).disabled.includes(X), 'and A\'s again after the base was rebuilt');
  // The base stream of X reaches the bystander only.
  for (const x of [A, B, C]) x.c.inbox.actorBatches.length = 0;
  for (let i = 0; i < 6; i++) peer.sendActorMoveBatch(epoch + sets!.base! * 16777216, [xPose]);
  await C.c.waitUntil(() => gotX(C.c), 'the bystander gets X');
  await settle();
  assert.equal(gotX(A.c), false, 'A (following B) never gets X\'s base poses');
  assert.equal(gotX(B.c), false, 'nor does B');
});

// OT3-1063 finding 066: Hircine's aspect stands only in the hunter's world (their `enabled` fact);
// a party member who fights it beside them must not run its OnDeath (aspect1Script writes
// BM_WildHunt 92 for whoever runs it, whatever their own hunt).
test('finding 066: a follower helping kill an actor only the anchor\'s world has is not granted its OnDeath', async (t) => {
  const { onLog } = await import('../src/log');
  const notOwn: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'quest.ondeath_not_own_world') notOwn.push(e as never); }));
  const { server, join } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  assert.equal(server.phaseFacts.set(A.charId, CELL, X, { t: 'enabled' }), true, "A's hunt enabled the aspect");
  await settle();
  assert.equal(server.world.ownWorldAgrees(B.me, CELL, X), true, 'alone, B sees its own world');
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitEvent('PhaseShift');
  assert.equal(server.world.ownWorldAgrees(A.me, CELL, X), true, 'the anchor');
  assert.equal(server.world.ownWorldAgrees(B.me, CELL, X), false, "following A: the aspect is A's world's, not B's");
  assert.equal(server.world.ownWorldAgrees(B.me, CELL, 'c:11:0'), true, 'an actor neither has a fact about');
  const kill = { recordId: 'bm_hircine_straspect', cellKey: CELL, killerId: B.me.id, refKey: X, hitters: [A.me.id, B.me.id] };
  server.world.onDeathCredit?.(CELL, { __refnum: { index: 10, contentFile: 0 } } as never, [A.me.id, B.me.id], kill);
  assert.equal(notOwn.length, 1, JSON.stringify(notOwn));
  assert.deepEqual(notOwn[0]?.['members'], ['Brannoc'], 'B, the killer, is the one left out; A keeps it');
  notOwn.length = 0;
  server.world.onDeathCredit?.(CELL, { __refnum: { index: 11, contentFile: 0 } } as never, [A.me.id, B.me.id], { ...kill, refKey: 'c:11:0' });
  assert.equal(notOwn.length, 0, 'a shared actor: both keep it');
});

// OT3-1063 finding 197: a fight copy (the anchor's `forked` fact) is the same actor the follower's own
// world holds alive. A writ holder who partied up mid-fight and helped kill it must run its OnDeath
// (BILL_MT_WritGalasa: Journal MT_WritGalasa 80/90), or finding 196's dead fact strands the writ.
test('finding 197: a follower helping kill the anchor\'s fork copy of an actor both worlds hold is granted its OnDeath', async (t) => {
  const { onLog } = await import('../src/log');
  const notOwn: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'quest.ondeath_not_own_world') notOwn.push(e as never); }));
  const { server, join } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  assert.equal(server.phaseFacts.set(A.charId, CELL, X, { t: 'forked', id: 'f1' }), true, "A's first blow forked the actor");
  await settle();
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitEvent('PhaseShift');
  assert.equal(server.world.ownWorldAgrees(B.me, CELL, X), true, "B's own world holds the original: the copy is the same actor");
  const kill = { recordId: 'galasa uvayn', cellKey: CELL, killerId: A.me.id, refKey: X, hitters: [A.me.id, B.me.id] };
  server.world.onDeathCredit?.(CELL, { __refnum: { index: 10, contentFile: 0 } } as never, [A.me.id, B.me.id], kill);
  assert.equal(notOwn.length, 0, JSON.stringify(notOwn));
  // Finding 066 stands: an actor only the anchor's world enabled is still not the follower's.
  assert.equal(server.phaseFacts.set(A.charId, CELL, 'c:11:0', { t: 'enabled' }), true);
  await settle();
  assert.equal(server.world.ownWorldAgrees(B.me, CELL, 'c:11:0'), false);
});

// OT3-1063 finding 067: the Note to Amaya stands only in the anchor's world (A's dialogue enabled
// it); a party member who reads it beside them runs AmayaJournal on their own engine, which writes
// `Journal A2_4_MiloGone 10` with no other check. That stage is not the follower's.
test('finding 067: a follower using an object only the anchor\'s world has does not take its journal stage', async (t) => {
  const { server, join } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  const R = (index: number) => ({ __refnum: { index, contentFile: 0 } });
  const stage = (charId: string) => server.playerStore.getCached(charId)?.journal?.['A2_4_MiloGone'];
  const regress = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'JournalEntry'
    && (e.value as { regress?: boolean }).regress === true).map((e) => (e.value as { index: number }).index);
  assert.equal(server.phaseFacts.set(A.charId, CELL, X, { t: 'enabled' }), true, "A's dialogue enabled the note");
  await settle();
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitEvent('PhaseShift');
  // B reads the note in A's world: the stage its script writes is refused, B's engine put back.
  B.c.sendEvent('ObjectActivated', { ref: R(10), cellKey: CELL, rid: 'bk_notetoamaya' });
  B.c.sendEvent('JournalEntry', { questId: 'A2_4_MiloGone', index: 10 });
  await B.c.waitUntil(() => regress(B.c).length > 0, 'B told to go back');
  assert.deepEqual(regress(B.c), [0], 'B never had the quest');
  assert.equal(stage(B.charId), undefined, "the note's stage is not in B's journal");
  // A, whose world it is, reads it: theirs.
  A.c.sendEvent('ObjectActivated', { ref: R(10), cellKey: CELL, rid: 'bk_notetoamaya' });
  A.c.sendEvent('JournalEntry', { questId: 'A2_4_MiloGone', index: 10 });
  await A.c.waitUntil(() => stage(A.charId) === 10, "A's stage");
  // B uses an object both worlds share: B's script's stage is B's.
  B.c.sendEvent('ObjectActivated', { ref: R(11), cellKey: CELL, rid: 'shared_book' });
  B.c.sendEvent('JournalEntry', { questId: 'A2_4_MiloGone', index: 10 });
  await B.c.waitUntil(() => stage(B.charId) === 10, "B's own use");
});
