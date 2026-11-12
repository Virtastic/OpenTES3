// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-319 with [sharing] scriptClasses OFF: the cross-character leaks the OT3-292/284 pass left
// open. Each rule is checked with two characters in one cell and one elsewhere, the party
// exception where one applies, and both orders of arrival.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { KillEffects, type KillEffectMode } from '../src/core/killeffects';
import type { Player, Roster } from '../src/core/players';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, system = false, cellKey = '0,0'): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `c${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);
const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;

const ACTOR = 'ms_bandit';
const QUEST = 'ms_bandits';

type Doc = { globals?: Record<string, number>; journal?: Record<string, number>; memberVars?: Record<string, Record<string, number>>; topics?: string[]; factions?: Record<string, unknown> };
interface Opts { mode?: KillEffectMode; party?: string[][]; fallback?: 'drop' | 'holders'; extra?: Record<string, unknown> }

export function harness(o: Opts = {}) {
  const mode = o.mode ?? 'observe';
  const party = o.party ?? [];
  const players = new Map<number, Player>();
  const docs = new Map<string, Doc>();
  const shared = { globals: {} as Record<string, { value: number; seq: number }> };
  const roster = {
    get: (id: number) => players.get(id),
    inWorld: () => [...players.values()],
    humansInWorld: () => [...players.values()].filter((p) => !p.system),
    activeForAccount: (acct: string) => [...players.values()].find((p) => p.accountKey === acct),
  } as unknown as Roster;
  const peer = fake(99, true);
  players.set(99, peer);
  const partyOf = (acct: string) => party.find((g) => g.includes(acct)) ?? [];
  let quests: Quests;
  const kills = new KillEffects({
    mode: () => mode,
    isKillStage: (a, q, i) => a === ACTOR && q === QUEST && i === 20,
    isKillGlobal: () => false,
    sharesKill: (killerId, m) => {
      const k = players.get(killerId);
      return !!k && partyOf(k.accountKey).includes(m.accountKey) && quests.creditEligible(k, m);
    },
  });
  quests = new Quests({
    roster,
    cells: { worldShared: () => shared, saveShared: () => {}, worldM7: () => ({ time: { daysPassed: 0, hour: 9 } }) },
    players: {
      getCached: (id: string) => docs.get(id),
      update: (id: string, fn: (d: object) => void) => { const d = docs.get(id) ?? {}; fn(d); docs.set(id, d); },
    },
    regressAllowed: () => false,
    worldGlobals: [],
    worldPeer: () => peer,
    allPeers: () => [peer],
    partyMembers: (acct: string) => partyOf(acct),
    killEffects: kills,
    ...(o.fallback ? { peerJournalFallback: () => o.fallback } : {}),
    ...(o.extra ?? {}),
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number, cellKey = '0,0') => {
    const p = fake(id, false, cellKey);
    (p as { lastInputAt?: number }).lastInputAt = Date.now();
    players.set(id, p);
    docs.set(p.charId, { journal: { [QUEST]: 10, other_q: 10 }, globals: {} });
    return p;
  };
  return { quests, kills, peer, add, docs, players };
}

// ---------------------------------------------------------------- 1. peer journal fallback

test('1: the peer\'s unattributed stage no death reaches is dropped (default drop), for every holder', () => {
  const h = harness({ fallback: 'drop' });
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'other_q', index: 20 }));
  for (const c of ['c1', 'c2', 'c3']) assert.equal(h.docs.get(c)?.journal?.other_q, 10, c);
  assert.equal(sentOf(a, 'JournalEntry').length + sentOf(b, 'JournalEntry').length + sentOf(far, 'JournalEntry').length, 0);
  // Each client's own copy of the script writes the stage for its own character.
  h.quests.handleEvent(a, 'JournalEntry', ev({ questId: 'other_q', index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.other_q, 20);
  assert.equal(h.docs.get('c2')?.journal?.other_q, 10);
});

test('1: the client\'s own write first, then the peer\'s copy: the client keeps it, nobody else gets it', () => {
  const h = harness({ fallback: 'drop' });
  const a = h.add(1); h.add(2); h.add(3, '30,30');
  h.quests.handleEvent(a, 'JournalEntry', ev({ questId: 'other_q', index: 20 }));
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'other_q', index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.other_q, 20);
  assert.equal(h.docs.get('c2')?.journal?.other_q, 10);
  assert.equal(h.docs.get('c3')?.journal?.other_q, 10);
});

test('1: a peer stage naming its causer still credits that causer; holders keeps the old fallback', () => {
  const h = harness({ fallback: 'drop' });
  const a = h.add(1); h.add(2);
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'other_q', index: 20, by: a.id }));
  assert.equal(h.docs.get('c1')?.journal?.other_q, 20);
  assert.equal(h.docs.get('c2')?.journal?.other_q, 10);
  const old = harness({ fallback: 'holders' });
  old.add(1); old.add(3, '30,30');
  old.quests.handleEvent(old.peer, 'JournalEntry', ev({ questId: 'other_q', index: 20 }));
  assert.equal(old.docs.get('c1')?.journal?.other_q, 20);
  assert.equal(old.docs.get('c3')?.journal?.other_q, 20);
});

test('1: a kill stage keeps the OT3-292 rule under drop (killer only)', () => {
  const h = harness({ fallback: 'drop' });
  const a = h.add(1); h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10);
});

// ---------------------------------------------------------------- 2. NPC local variables

function mvHarness(isolate = true) {
  const cellDocs = new Map<string, { memberVars?: Record<string, Record<string, number>> }>();
  const h = harness({
    extra: {
      memberVarIsolation: () => isolate,
      holderOf: () => 99,
    },
  });
  // Quests reads cells.get / markDirty for the shared record.
  const cells = (h.quests as unknown as { ctx: { cells: Record<string, unknown> } }).ctx.cells;
  cells.get = async (k: string) => { const d = cellDocs.get(k) ?? {}; cellDocs.set(k, d); return d; };
  cells.markDirty = () => {};
  return { ...h, cellDocs };
}
const NPC = 4242; // a runtime actor's net id (content refs travel as RefNum userdata)
const mv = (name: string, value: number, extra: Record<string, unknown> = {}) =>
  ev({ net: NPC, name, value, cellKey: '0,0', ...extra });
const tick = () => new Promise((r) => setImmediate(r));
function ownVar(h: ReturnType<typeof mvHarness>, charId: string, name: string) {
  const cell = h.docs.get(charId)?.memberVars?.['0,0'];
  return cell ? Object.values(cell)[0]?.[name] : undefined;
}

test('2: A\'s own write is A\'s; the peer\'s reaction to it goes to A alone, not to B or the shared record', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.quests.handleEvent(a, 'MemberVarUpdate', mv('talkedtopc', 1));
  assert.equal(ownVar(h, 'c1', 'talkedtopc'), 1);
  assert.equal(sentOf(h.peer, 'MemberVarUpdate').length, 1, 'forwarded to the peer, which runs the NPC');
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 0);
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 2));
  await tick();
  assert.equal(ownVar(h, 'c1', 'state'), 2, 'the peer\'s copy reacted to A: A\'s');
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 1);
  assert.equal(sentOf(b, 'MemberVarUpdate').length + sentOf(far, 'MemberVarUpdate').length, 0, 'B never gets A\'s flag pushed');
  assert.equal(Object.keys(h.cellDocs.get('0,0')?.memberVars ?? {}).length, 0, 'not in the shared cell record');
});

test('2: an activation is a touch too; past the window the peer\'s write is the world\'s again', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(a, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('doonce', 1));
  assert.equal(ownVar(h, 'c1', 'doonce'), 1);
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 0);
  const touch = (h.quests as unknown as { memberTouch: Map<string, { at: number }> }).memberTouch;
  for (const t of touch.values()) t.at -= Quests.MEMBER_CAUSE_MS + 1;
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('timer', 5));
  await tick();
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 1, 'unattributed: the cell hears it');
  assert.ok(h.cellDocs.get('0,0')?.memberVars, 'and it is in the shared record');
});

test('2: an unattributed peer value is not pushed over a character\'s own different value', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(a, 'MemberVarUpdate', mv('talkedtopc', 1));
  const touch = (h.quests as unknown as { memberTouch: Map<string, { at: number }> }).memberTouch;
  for (const t of touch.values()) t.at -= Quests.MEMBER_CAUSE_MS + 1;
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('talkedtopc', 0));
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 0, 'A keeps its 1');
  assert.deepEqual(sentOf(b, 'MemberVarUpdate').map((x) => x.value), [0], 'B (no own value) hears the world\'s');
  assert.equal(ownVar(h, 'c1', 'talkedtopc'), 1);
});

test('2: both orders: the peer drives a var first, then a character writes its own', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 3));
  // B has never kept this var: the OT3-4E rule stands (refused, told the peer's value).
  h.quests.handleEvent(b, 'MemberVarUpdate', mv('state', 9));
  assert.equal(ownVar(h, 'c2', 'state'), undefined);
  assert.deepEqual(sentOf(b, 'MemberVarUpdate').at(-1)?.value, 3);
  // A already keeps its own value of it: never refused for the peer.
  h.quests.handleEvent(a, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 4)); // A's touch: A's value 4
  assert.equal(ownVar(h, 'c1', 'state'), 4);
  h.quests.handleEvent(a, 'MemberVarUpdate', mv('state', 5));
  assert.equal(ownVar(h, 'c1', 'state'), 5, 'A\'s own write kept');
});

test('2: two characters touching the NPC inside the window: the shared path; isolation off: the old rule', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(a, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(b, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 1));
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 1);
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 1);
  const off = mvHarness(false);
  const oa = off.add(1), ob = off.add(2);
  off.quests.handleEvent(oa, 'MemberVarUpdate', mv('talkedtopc', 1));
  off.quests.handleEvent(off.peer, 'MemberVarUpdate', mv('state', 2));
  assert.equal(sentOf(ob, 'MemberVarUpdate').length, 1, 'off: the cell hears the peer');
  await tick();
});
