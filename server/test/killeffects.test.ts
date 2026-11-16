// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-292 with [sharing] scriptClasses OFF: every client runs a dead NPC's local script, so a
// bystander's own engine reports the stage / global its OnDeath reaches. The killer (and a party
// member the OT3-90 rule credits) keeps it; a bystander's is observed or, under enforce, refused.
// The peer's unattributed copy goes to the killer, never to every holder of the quest.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { KillEffects, type KillEffectMode } from '../src/core/killeffects';
import { ContentTable } from '../src/core/content-table';
import { tmpDataDir } from './helpers';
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
const GLOBAL = 'ms_bandit_dead';

function harness(mode: KillEffectMode, party: string[][] = []) {
  const players = new Map<number, Player>();
  const docs = new Map<string, { globals?: Record<string, number>; journal?: Record<string, number> }>();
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
  const talking = new Set<number>();
  let quests: Quests;
  const kills = new KillEffects({
    mode: () => mode,
    isKillStage: (a, q, i) => a === ACTOR && q === QUEST && i === 20,
    isKillGlobal: (a, n) => a === ACTOR && n === GLOBAL,
    playerOf: (id) => players.get(id),
    talking: (p) => talking.has(p.id),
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
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number, cellKey = '0,0') => {
    const p = fake(id, false, cellKey);
    (p as { lastInputAt?: number }).lastInputAt = Date.now();
    players.set(id, p);
    docs.set(p.charId, { journal: { [QUEST]: 10 }, globals: { [GLOBAL]: 0 } });
    return p;
  };
  // The same character on a new connection: a new player id, the same charId and account.
  const relog = (old: Player, id: number) => {
    players.delete(old.id);
    const p = fake(id, false, old.cellKey);
    (p as { charId: string }).charId = old.charId;
    (p as { accountKey: string }).accountKey = old.accountKey;
    (p as { lastInputAt?: number }).lastInputAt = Date.now();
    players.set(id, p);
    return p;
  };
  return { quests, kills, peer, add, docs, relog, talking };
}

// Both clients' engines ran the bandit's OnDeath: each reports the stage and the global.
function bothReport(h: ReturnType<typeof harness>, ...ps: Player[]) {
  for (const p of ps) {
    h.quests.handleEvent(p, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
    h.quests.handleEvent(p, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 1 }));
  }
}

test('enforce: A kills, B (same quest, same cell) is a bystander: B\'s journal and global do not move', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  bothReport(h, a, b);
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20, 'the killer keeps the stage');
  assert.equal(h.docs.get('c1')?.globals?.[GLOBAL], 1);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10, 'the bystander does not');
  assert.equal(h.docs.get('c2')?.globals?.[GLOBAL], 0);
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [{ name: GLOBAL, value: 0 }], 'B\'s engine is told its own value back');
});

test('observe (the default): the bystander is counted, nothing is refused', () => {
  const h = harness('observe');
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  bothReport(h, a, b);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c2')?.globals?.[GLOBAL], 1);
});

test('enforce: a party member present with the killer shares the kill (OT3-90)', () => {
  const h = harness('enforce', [['p1', 'p2']]);
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  bothReport(h, a, b);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c2')?.globals?.[GLOBAL], 1);
});

test('enforce: a death with no killer named is every witness\'s (the guard / fall rule)', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0' });
  bothReport(h, a, b);
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20);
});

test('enforce: an unrelated stage, a far cell, mode off: untouched; an old fought death is still its killer\'s', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  const t0 = Date.now() - KillEffects.WINDOW_MS - 1;
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id }, t0);
  bothReport(h, b);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10, 'outside the window it is a replay of A\'s kill (OT3-616): still not B\'s');
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  bothReport(h, far);
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 20, 'a reporter who cannot see the death is not its bystander');
  h.quests.handleEvent(b, 'JournalEntry', ev({ questId: 'other_q', index: 5 }));
  assert.equal(h.docs.get('c2')?.journal?.['other_q'], 5);
  const off = harness('off');
  const oa = off.add(1), ob = off.add(2);
  off.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: oa.id });
  bothReport(off, ob);
  assert.equal(off.docs.get('c2')?.journal?.[QUEST], 20);
});

test('the peer\'s unattributed kill stage goes to the killer, not every holder of the quest', () => {
  const h = harness('observe');
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10, 'bystander');
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 10, 'across the map');
  assert.equal(sentOf(b, 'JournalEntry').length + sentOf(far, 'JournalEntry').length, 0);
});

test('the peer\'s unattributed kill stage with no killer: witnesses on the quest only', () => {
  const h = harness('observe');
  h.add(1); h.add(3, '30,30');
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0' });
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 10);
});

test('content table: OnDeath globals come from the attached script\'s analysis', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses({
    banditscript: { run: 'client', attachedTo: ['MS_Bandit'], analysis: { onDeath: true, globalsWritten: ['MS_Bandit_Dead'] } },
    other: { run: 'client', attachedTo: ['ms_other'], analysis: { onDeath: false, globalsWritten: ['x'] } },
  } as never);
  assert.equal(ct.isKillGlobal('ms_bandit', 'ms_bandit_dead'), true);
  assert.equal(ct.isKillGlobal('ms_other', 'x'), false);
  ct.setStoryKills({ MS_Bandit: [{ quest: 'MS_Bandits', index: 20 }] });
  assert.equal(ct.isKillStage('ms_bandit', 'ms_bandits', 20), true);
  assert.equal(ct.isKillStage('ms_bandit', 'ms_bandits', 30), false);
});

// Combat fix: the peer's `hitters` (melee, summons, followers) are fighters of the death.
test('hitters named by the peer are fighters; a non-human id is not', () => {
  const k = new KillEffects({ mode: () => 'enforce', isKillStage: () => false, isKillGlobal: () => false,
    sharesKill: () => false, isHuman: (id) => id !== 99 });
  assert.deepEqual(k.fightersOf({ recordId: 'rat', cellKey: '0,0', hitters: [3, 99, 4] }).sort(), [3, 4]);
});

// OT3-616 (s430): A kills, the NPC attacked B (ActorAI combat, and B is its target at death).
// B never landed a blow: B's journal, global and tally do not move under enforce, and the peer's
// unattributed copy of the stage goes to A only.
test('enforce: a bystander the NPC attacked is not a fighter next to a known hitter (s430)', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.kills.noteTarget('c:9', b.id);
  h.kills.noteFight('c:9', a.id); // A's relayed hit
  const kill = { recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: b.id, hitters: [a.id] };
  assert.ok(!h.kills.fightersOf(kill).includes(b.id), 'B is no fighter');
  assert.equal(h.kills.tallyCredit(b, kill), false, 'B\'s tally');
  assert.equal(h.kills.tallyCredit(a, kill), true);
  h.kills.noteKill(kill);
  bothReport(h, a, b);
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20, 'the killer keeps it');
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10, 'the attacked bystander does not');
  assert.equal(h.docs.get('c2')?.globals?.[GLOBAL], 0);
  const p = harness('observe');
  const pa = p.add(1), pb = p.add(2);
  p.kills.noteTarget('c:9', pb.id);
  p.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: pb.id, hitters: [pa.id] });
  p.quests.handleEvent(p.peer, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
  assert.equal(p.docs.get('c1')?.journal?.[QUEST], 20);
  assert.equal(p.docs.get('c2')?.journal?.[QUEST], 10, 'the peer\'s copy is not the attacked bystander\'s');
});

test('no blow known (a peer without hitters): the humans it targeted are its fighters, as before', () => {
  const k = new KillEffects({ mode: () => 'enforce', isKillStage: () => false, isKillGlobal: () => false, sharesKill: () => false });
  k.noteTarget('c:9', 2);
  assert.deepEqual(k.fightersOf({ recordId: 'x', cellKey: '0,0', refKey: 'c:9', foe: 3 }).sort(), [2, 3]);
  k.noteFight('c:9', 4);
  assert.deepEqual(k.fightersOf({ recordId: 'x', cellKey: '0,0', refKey: 'c:9', foe: 3 }), [4]);
});

// OT3-616 (s430, release sweep): refused inside the window, B relogged beside the corpse; its
// fresh engine killed the puppet to match the cell's record, the corpse's script read OnDeath
// again and B reported the stage a minute later, when no death was recent and everything was
// applied. B's stored journal, and the JournalSync its next login restores from, stay at 10.
test('enforce: a bystander who relogs beside the corpse and replays its OnDeath later still gets nothing (s430)', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  const t0 = Date.now() - 60_000; // the kill, a minute ago: far outside the 15 s window
  h.kills.noteTarget('c:9', b.id, t0);
  const kill = { recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', foe: b.id, hitters: [a.id], witnesses: [a.id, b.id] };
  h.kills.noteKill(kill, t0);
  h.docs.get('c1')!.journal![QUEST] = 20; // the killer's own report was applied then
  const b2 = h.relog(b, 5);
  h.quests.sendJournalSync(b2);
  assert.equal((sentOf(b2, 'JournalSync')[0]!.quests as Record<string, number>)[QUEST], 10, 'the relog restores the writ stage');
  bothReport(h, b2); // the replayed OnDeath on B's fresh engine
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 10, 'B\'s stored journal after the replay');
  assert.equal(h.docs.get('c2')?.globals?.[GLOBAL], 0, 'B\'s stored global after the replay');
  const b3 = h.relog(b2, 6);
  h.quests.sendJournalSync(b3);
  assert.equal((sentOf(b3, 'JournalSync')[0]!.quests as Record<string, number>)[QUEST], 10, 'and the next login still restores 10');
  // A stranger on the quest who walks in later is no owner either.
  const c = h.add(3);
  bothReport(h, c);
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 10, 'a late arrival at the corpse');
  // The killer's own relog replays it too: its character owns the death.
  h.docs.get('c1')!.journal![QUEST] = 10;
  const a2 = h.relog(a, 7);
  bothReport(h, a2);
  assert.equal(h.docs.get('c1')?.journal?.[QUEST], 20, 'the killer, on a new connection, keeps the stage');
  assert.equal(h.docs.get('c1')?.globals?.[GLOBAL], 1);
});

test('a replayed death: a dialogue result is the reporter\'s; far away, an unfought death and observe refuse nothing; it is forgotten after REPLAY_MS', () => {
  const t0 = Date.now() - 60_000;
  const kill = (hitters: number[]) => ({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', witnesses: [1, 2], ...(hitters.length ? { hitters } : {}) });
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2), far = h.add(3, '30,30');
  h.kills.noteKill(kill([a.id]), t0);
  h.talking.add(b.id);
  bothReport(h, b, far);
  assert.equal(h.docs.get('c2')?.journal?.[QUEST], 20, 'talking: a dialogue result');
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], 20, 'cannot see the corpse: not its replay');
  // Nobody fought it (a guard, a fall): every arrival's, as before.
  const u = harness('enforce');
  u.add(1); const ub = u.add(2);
  u.kills.noteKill(kill([]), t0);
  bothReport(u, ub);
  assert.equal(u.docs.get('c2')?.journal?.[QUEST], 20);
  // ...and such a death after a fought one of the same record here supersedes it.
  const s = harness('enforce');
  const sa = s.add(1), sb = s.add(2);
  s.kills.noteKill(kill([sa.id]), t0 - 60_000);
  s.kills.noteKill(kill([]), t0);
  bothReport(s, sb);
  assert.equal(s.docs.get('c2')?.journal?.[QUEST], 20, 'the newest death of the record is nobody\'s in particular');
  // Observe: counted, applied.
  const o = harness('observe');
  const oa = o.add(1), ob = o.add(2);
  o.kills.noteKill(kill([oa.id]), t0);
  bothReport(o, ob);
  assert.equal(o.docs.get('c2')?.journal?.[QUEST], 20);
  // Forgotten after REPLAY_MS.
  const old = harness('enforce');
  const la = old.add(1), lb = old.add(2);
  old.kills.noteKill(kill([la.id]), Date.now() - KillEffects.REPLAY_MS - 1000);
  bothReport(old, lb);
  assert.equal(old.docs.get('c2')?.journal?.[QUEST], 20);
});
