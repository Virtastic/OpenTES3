// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-319 with [sharing] scriptClasses OFF: the cross-character leaks the OT3-292/284 pass left
// open. Each rule is checked with two characters in one cell and one elsewhere, the party
// exception where one applies, and both orders of arrival.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { KillEffects, type KillEffectMode } from '../src/core/killeffects';
import type { Player, Roster } from '../src/core/players';
import { metrics } from '../src/metrics';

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

type Doc = { globals?: Record<string, number>; journal?: Record<string, number>; memberVars?: Record<string, Record<string, Record<string, number>>>; topics?: string[]; factions?: Record<string, unknown> };
interface Opts { mode?: KillEffectMode; party?: string[][]; fallback?: 'drop' | 'holders'; kinds?: string[]; extra?: Record<string, unknown> }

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
    isKillEffect: (a, k) => a === ACTOR && (o.kinds ?? []).includes(k),
    talking: (p) => quests.talkingOrJustTalked(p.id),
    isHuman: (id) => { const p = players.get(id); return !!p && p.system !== true; },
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

function mvHarness(isolate = true, classesOn = false) {
  const cellDocs = new Map<string, { memberVars?: Record<string, Record<string, number>> }>();
  const h = harness({
    extra: {
      memberVarIsolation: () => isolate,
      holderOf: () => 99,
      ...(classesOn ? { scriptClasses: () => ({ world: [], client: [], both: [] }) } : {}),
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

// ---------------------------------------------------------------- 3. other OnDeath effects

const fac = (rank: number) => ev({ factionId: 'mages guild', rank });
const topic = (t: string) => ev({ topics: new Map([[1, t]]) });

test('3: enforce: A kills an NPC whose OnDeath raises rank / adds a topic; B in the cell keeps neither, C elsewhere and A do', () => {
  const h = harness({ mode: 'enforce', kinds: ['faction', 'topic', 'item'] });
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  for (const p of [a, b, far]) { h.quests.handleEvent(p, 'FactionUpdate', fac(9)); h.quests.handleEvent(p, 'TopicsLearned', topic('archmage')); }
  assert.ok(h.docs.get('c1')?.factions?.['mages guild']);
  assert.deepEqual(h.docs.get('c1')?.topics, ['archmage']);
  assert.equal(h.docs.get('c2')?.factions, undefined, 'the bystander\'s rank is not stored');
  assert.equal(h.docs.get('c2')?.topics, undefined);
  assert.ok(h.docs.get('c3')?.factions?.['mages guild'], 'a player who cannot see the death is not its bystander');
});

test('3: observe counts and applies; a party member present shares; a talker\'s change is its own', () => {
  const before = metrics.killEffectBystander.get({ kind: 'faction', mode: 'observe' }) ?? 0;
  const h = harness({ mode: 'observe', kinds: ['faction'] });
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(b, 'FactionUpdate', fac(9));
  assert.ok(h.docs.get('c2')?.factions?.['mages guild']);
  assert.equal((metrics.killEffectBystander.get({ kind: 'faction', mode: 'observe' }) ?? 0) - before, 1);
  const p = harness({ mode: 'enforce', kinds: ['faction'], party: [['p1', 'p2']] });
  const pa = p.add(1), pb = p.add(2);
  p.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: pa.id });
  p.quests.handleEvent(pb, 'FactionUpdate', fac(9));
  assert.ok(p.docs.get('c2')?.factions?.['mages guild'], 'party');
  const t = harness({ mode: 'enforce', kinds: ['faction'] });
  const ta = t.add(1), tb = t.add(2);
  t.quests.handleEvent(tb, 'DialogueLock', ev({ net: 77, cellKey: '0,0', want: true }));
  t.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: ta.id });
  assert.equal(t.quests.talkingOrJustTalked(tb.id), true);
  t.quests.handleEvent(tb, 'FactionUpdate', fac(9));
  assert.ok(t.docs.get('c2')?.factions?.['mages guild'], 'a conversation\'s result is the talker\'s');
});

test('3: both orders: B\'s change before the death is B\'s; a death with no OnDeath effect of that kind is not linked', () => {
  const h = harness({ mode: 'enforce', kinds: ['topic'] });
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(b, 'FactionUpdate', fac(3));
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(b, 'FactionUpdate', fac(4));
  assert.equal((h.docs.get('c2')?.factions?.['mages guild'] as { rank: number }).rank, 4, 'faction is not a kind this OnDeath has');
  h.quests.handleEvent(b, 'TopicsLearned', topic('x'));
  assert.equal(h.docs.get('c2')?.topics, undefined);
});

test('3: items: a bystander\'s OnDeath grant is counted under enforce too, never refused (no ledger to undo it)', () => {
  const h = harness({ mode: 'enforce', kinds: ['item'] });
  const a = h.add(1), b = h.add(2);
  const before = metrics.killEffectBystander.get({ kind: 'item', mode: 'enforce' }) ?? 0;
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.kills.allowEffect(a, 'item', 'gold_001');
  h.kills.allowEffect(b, 'item', 'gold_001');
  assert.equal((metrics.killEffectBystander.get({ kind: 'item', mode: 'enforce' }) ?? 0) - before, 1, 'B only');
});

test('3: content table: OnDeath kinds from the analysis (AddItem on the player, PCRaiseRank, addsTopic)', async () => {
  const { ContentTable } = await import('../src/core/content-table');
  const { tmpDataDir } = await import('./helpers');
  const { analyzeScript } = await import('../tools/scan-quests.mjs' as string);
  const ct = await ContentTable.load(tmpDataDir());
  const trebonius = analyzeScript('begin t\nif ( OnDeath == 1 )\nPCRaiseRank "Mages Guild"\nplayer->AddItem gold_001 10\nAddTopic "archmage"\nendif\nend', new Set());
  assert.equal(trebonius.addsTopic, true);
  ct.setScriptClasses({
    treboniusscript: { run: 'client', attachedTo: ['Trebonius'], analysis: trebonius },
    plain: { run: 'client', attachedTo: ['rat'], analysis: { onDeath: true, readsPlayer: [], refWrites: ['additem'] } },
  } as never);
  assert.equal(ct.isKillEffect('trebonius', 'faction'), true);
  assert.equal(ct.isKillEffect('trebonius', 'item'), true);
  assert.equal(ct.isKillEffect('trebonius', 'topic'), true);
  assert.equal(ct.isKillEffect('rat', 'item'), false, 'AddItem on itself, not the player');
});

// ---------------------------------------------------------------- 4. the kill tally

test('4: tally: the killer and a sharing party member count; a bystander is not credited in observe or enforce (OT3-1452)', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const h = harness({ mode, party: [['p1', 'p3']] });
    const a = h.add(1), b = h.add(2), mate = h.add(3);
    const kill = { recordId: ACTOR, cellKey: '0,0', killerId: a.id };
    assert.equal(h.kills.tallyCredit(a, kill), true);
    assert.equal(h.kills.tallyCredit(mate, kill), true, 'party');
    assert.equal(h.kills.tallyCredit(b, kill), false, mode);
  }
});

test('4: tally: no human killer (a guard, a fall, the peer as holder): every witness, as before; off: everyone', () => {
  const h = harness({ mode: 'enforce' });
  const b = h.add(2);
  assert.equal(h.kills.tallyCredit(b, { recordId: ACTOR, cellKey: '0,0' }), true);
  assert.equal(h.kills.tallyCredit(b, { recordId: ACTOR, cellKey: '0,0', killerId: 99 }), true, 'the peer is the holder, not a killer');
  const off = harness({ mode: 'off' });
  const ob = off.add(2); off.add(1);
  assert.equal(off.kills.tallyCredit(ob, { recordId: ACTOR, cellKey: '0,0', killerId: 1 }), true);
});

// ---------------------------------------------------------------- 5. assists

test('5: enforce: a non-party co-fighter (hit it; OT3-616: being targeted only when no blow is known) keeps the stage; a mere witness does not', () => {
  const h = harness({ mode: 'enforce' });
  const a = h.add(1), helper = h.add(2), watcher = h.add(4), far = h.add(3, '30,30');
  h.kills.noteFight('c:9', helper.id); // helper's spell landed on it
  // the peer reported it: A's own blows (hitters), A its target at death
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: a.id, hitters: [a.id] });
  for (const p of [a, helper, watcher, far]) h.quests.handleEvent(p, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20, 'the killer (its blows)');
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20, 'the assist');
  assert.equal(h.docs.get('c4')?.journal?.[QUEST], 10, 'the witness');
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 20, 'cannot see the death: not its bystander');
});

test('5: the peer as holder with no fighter is the witness rule; an old fight is no assist; a fight after the death is not either', () => {
  const h = harness({ mode: 'enforce' });
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9' });
  h.quests.handleEvent(b, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20, 'no human fought it: every witness');
  const o = harness({ mode: 'enforce' });
  const oa = o.add(1), ob = o.add(2);
  o.kills.noteFight('c:9', ob.id, Date.now() - KillEffects.ASSIST_MS - 1);
  o.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: oa.id });
  o.kills.noteFight('c:9', ob.id); // after the death: the next spawn's fight, not this one's
  o.quests.handleEvent(ob, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(o.docs.get('c2')?.journal?.[QUEST], 10);
  void a;
});

test('5: both orders: the helper\'s report before the killer\'s, and the tally for an assist', () => {
  const h = harness({ mode: 'enforce' });
  const a = h.add(1), b = h.add(2), w = h.add(3);
  h.kills.noteFight('c:9', b.id);
  const kill = { recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: a.id, hitters: [a.id] };
  assert.equal(h.kills.tallyCredit(b, kill), true, 'assist: tally');
  assert.equal(h.kills.tallyCredit(w, kill), false, 'witness: no tally under enforce');
  h.kills.noteKill(kill);
  h.quests.handleEvent(b, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  h.quests.handleEvent(a, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20);
  // The peer's unattributed copy goes to the fighters.
  const p = harness({ mode: 'observe' });
  const pa = p.add(1); p.add(2);
  p.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: pa.id });
  p.quests.handleEvent(p.peer, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(p.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(p.docs.get('c2')?.journal?.[QUEST], 10);
});

// OT3-278: WaitOneDay-style locals read the clock, and with classes off the client's copy runs
// on the character's personal clock while the peer's runs on the shared one. The peer's copy
// rewriting the var the character just wrote was attributed back to it: a loop, and the day
// counter ran away. That echo is dropped; the peer's write of ANOTHER var still reaches A.
test('2: classes off: the peer rewriting the var A just wrote (its own clock) is not pushed back to A', async () => {
  const h = mvHarness();
  const a = h.add(1), b = h.add(2);
  h.quests.handleEvent(a, 'MemberVarUpdate', mv('currentday', 20)); // A's personal Day
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('currentday', 19)); // the shared Day
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 0, 'the peer echo went back to A');
  assert.equal(ownVar(h, 'c1', 'currentday'), 20, "A's own value was overwritten");
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 0);
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 2)); // another var: A's as before
  await tick();
  assert.equal(ownVar(h, 'c1', 'state'), 2);
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 1);
  // With classes on, the peer's copy is the only one that runs a world-class local: kept.
  const on = mvHarness(true, true);
  const a2 = on.add(1);
  on.quests.handleEvent(a2, 'MemberVarUpdate', mv('currentday', 20));
  on.quests.handleEvent(on.peer, 'MemberVarUpdate', mv('currentday', 19));
  await tick();
  assert.equal(ownVar(on, 'c1', 'currentday'), 19);
});

// OT3-340: with classes off the peer also runs every client-class (quest) script against its
// dummy (journal 0, SayDone at once, GetButtonPressed -1, its own Random), and its copy of such a
// script's locals went to the shared cell record and every client in the cell. The peer names the
// script; [sharing] peerClientLocals 'drop' keeps those writes off the record, the causer and the
// cell (the default since OT3-792), 'observe' only counts them. A world-class script's locals are untouched.
function mvClassHarness(mode: 'observe' | 'drop' | undefined, classesOn = false) {
  const classOf: Record<string, string> = { thirskrubble: 'client', guardscript: 'world', ambientscript: 'both' };
  const h = mvHarness(true, classesOn);
  const ctx = (h.quests as unknown as { ctx: Record<string, unknown> }).ctx;
  ctx.scriptCensusClass = (id: string) => classOf[id.toLowerCase()];
  if (mode) ctx.peerClientLocals = () => mode;
  return h;
}
const counted = async (result: string) => metrics.memberVarIsolation.get({ result }) ?? 0;

test('2: OT3-340 drop: the peer\'s copy of a client-class script\'s local is not filed or relayed', async () => {
  const h = mvClassHarness('drop');
  const b = h.add(2);
  const before = await counted('peer_client_class_dropped');
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 3, { script: 'ThirskRubble' }));
  await tick();
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 0, 'the cell heard the dummy\'s branch');
  assert.equal(Object.keys(h.cellDocs.get('0,0')?.memberVars ?? {}).length, 0, 'filed in the shared record');
  assert.equal(await counted('peer_client_class_dropped'), before + 1);
  // Attributed (A just touched the NPC): A's client runs the script itself; not pushed to A either.
  const a = h.add(1);
  h.quests.handleEvent(a, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 4, { script: 'thirskrubble' }));
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 0);
  assert.equal(ownVar(h, 'c1', 'state'), undefined);
});

test('2: OT3-340 drop: world-class, both, unnamed and classes-on writes take the old path', async () => {
  for (const [script, extra] of [['guardscript', {}], ['ambientscript', {}], [undefined, {}]] as const) {
    const h = mvClassHarness('drop');
    const b = h.add(2);
    h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('timer', 5, { ...(script ? { script } : {}), ...extra }));
    await tick();
    assert.equal(sentOf(b, 'MemberVarUpdate').length, 1, `${script ?? 'unnamed'}: the cell hears it`);
    assert.ok(h.cellDocs.get('0,0')?.memberVars, `${script ?? 'unnamed'}: in the shared record`);
  }
  const on = mvClassHarness('drop', true);
  const b = on.add(2);
  on.quests.handleEvent(on.peer, 'MemberVarUpdate', mv('state', 3, { script: 'thirskrubble' }));
  await tick();
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 1, 'classes on: the peer\'s copy is not judged here');
});

test('2: OT3-340 observe (the opt-out since OT3-792): counted, handled as before', async () => {
  for (const mode of ['observe'] as const) {
    const h = mvClassHarness(mode);
    const b = h.add(2);
    const before = await counted('peer_client_class_observed');
    h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 3, { script: 'thirskrubble' }));
    await tick();
    assert.equal(sentOf(b, 'MemberVarUpdate').length, 1);
    assert.ok(h.cellDocs.get('0,0')?.memberVars);
    assert.equal(await counted('peer_client_class_observed'), before + 1);
  }
});

// OT3-792 (s726): unset is 'drop'. The peer's copy of hircine2Script (client-class, scriptClasses
// off) relayed speech=11 / messageOn=1 to A, who had never touched Hircine (no causer), and A's
// own run skipped its journal line and box. A world-class script's locals still reach the cell.
test('2: OT3-792 the default (unset) drops a peer write of a client-class script\'s local; a world-class one is still relayed', async () => {
  const h = mvClassHarness(undefined);
  const a = h.add(1);
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('speech', 11, { script: 'ThirskRubble' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('messageon', 1, { script: 'ThirskRubble' }));
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 0, 'A heard the peer\'s copy of a client-class script');
  assert.equal(Object.keys(h.cellDocs.get('0,0')?.memberVars ?? {}).length, 0, 'filed for the next entrant');
  // A's own write of the same local is not refused as the peer's (nothing was recorded as peer-driven).
  h.quests.handleEvent(a, 'MemberVarUpdate', mv('speech', 9, { script: 'ThirskRubble' }));
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 0, 'A was told to take the peer\'s value');
  assert.equal(ownVar(h, 'c1', 'speech'), 9, 'A\'s own value is A\'s');
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('timer', 5, { script: 'guardscript' }));
  await tick();
  assert.equal(sentOf(a, 'MemberVarUpdate').length, 1, 'a world-class script\'s local still reaches the cell');
});

// OT3-1063 finding 727: Mehra Milo walks to the back of the library and her script, on the sim peer, notes it once
// (travelDone). A player who talks to her again on the way touched her inside the window: filed as theirs alone, the
// note never reached the next visitor, who was told to follow her at every visit.
test('2: finding 727: what a script notes that nobody\'s word can set is the world\'s, also right after a touch', async () => {
  const h = mvHarness(true, true);
  (h.quests as unknown as { ctx: { selfKeptScript: (id: string) => boolean } }).ctx.selfKeptScript = (id) => id.toLowerCase() === 'mehramiloscript';
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.quests.handleEvent(a, 'ObjectActivated', ev({ net: NPC, cellKey: '0,0' }));
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('travelDone', 1, { script: 'MehraMiloScript' }));
  await tick();
  assert.deepEqual(sentOf(a, 'MemberVarUpdate').map((x) => x.value), [1], 'A, who touched her, hears it');
  assert.deepEqual(sentOf(b, 'MemberVarUpdate').map((x) => x.value), [1], 'so does B beside her');
  assert.equal(sentOf(far, 'MemberVarUpdate').length, 0);
  assert.equal(Object.values(h.cellDocs.get('0,0')?.memberVars ?? {})[0]?.travelDone, 1, 'and it waits in the cell for the next visitor');
  // Any other script of the peer's still answers the one who touched its NPC.
  h.quests.handleEvent(h.peer, 'MemberVarUpdate', mv('state', 2, { script: 'somebodyelse' }));
  await tick();
  assert.equal(ownVar(h, 'c1', 'state'), 2);
  assert.equal(sentOf(b, 'MemberVarUpdate').length, 1);
});
