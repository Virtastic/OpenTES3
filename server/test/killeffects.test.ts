// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-292 with [sharing] scriptClasses OFF: every client runs a dead NPC's local script, so a
// bystander's own engine reports the stage / global its OnDeath reaches. The killer (and a party
// member the OT3-90 rule credits) keeps it; a bystander's is observed or, under enforce, refused.
// The peer's unattributed copy goes to the killer, never to every holder of the quest.

import { tmpDir } from './tmpdirs';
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
const SPELL = 'corprus'; // the spell ACTOR's OnDeath script adds to the player (a table that names it)
const VAMP = 'gladroon'; // an Aundae lair vampire: Vampire_Aundae's OnDeath moves VampKills (finding 036)
const GUILDMASTER = 'sjoring hard-heart'; // finding 190: OnDeath PCRaiseRank x2, no journal
const OLD_TABLE_ACTOR = 'old_table_actor'; // an older table: its script adds some spell, unnamed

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
  const reports: [number, string, string, number][] = []; // finding 1554: what closes an open death
  // OT3-616: the content's value of a global (global-defaults.json); empty = an older table set.
  const defaults: Record<string, number> = {};
  let quests: Quests;
  const kills = new KillEffects({
    mode: () => mode,
    isKillStage: (a, q, i) => a === ACTOR && q === QUEST && i === 20,
    isKillGlobal: (a, n) => (a === ACTOR && n === GLOBAL) || (a === VAMP && n === 'vampkills'),
    isKillEffect: (a, k) => a === GUILDMASTER && k === 'faction', // finding 190: sjoringScript's PCRaiseRank
    isKillSpell: (a, sp) => (a === ACTOR && sp.toLowerCase() === SPELL ? 'exact' : a === OLD_TABLE_ACTOR ? 'coarse' : false),
    playerOf: (id) => players.get(id),
    talking: (p) => talking.has(p.id),
    reported: (p, kind, what, moved) => { reports.push([p.id, kind, what, moved ?? 1]); },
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
    globalDefault: (name: string) => defaults[name],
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
  return { quests, kills, peer, add, docs, relog, talking, defaults, reports };
}

// Both clients' engines ran the bandit's OnDeath: each reports the stage and the global.
function bothReport(h: ReturnType<typeof harness>, ...ps: Player[]) {
  for (const p of ps) {
    h.quests.handleEvent(p, 'JournalEntry', ev({ questId: QUEST, index: 20 }));
    h.quests.handleEvent(p, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 1 }));
  }
}

test('finding 1554: a refused report says of no death of the reporter\'s own that it was read; an accepted one by how much it moved', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.kills.noteKill({ recordId: GUILDMASTER, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 1 }));
  assert.equal(h.kills.allowEffect(b, 'faction', 'fighters guild'), false);
  assert.deepEqual(h.reports, []);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 2 }));
  assert.equal(h.kills.allowEffect(a, 'faction', 'fighters guild'), true);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 2 })); // told again: nothing moved
  assert.deepEqual(h.reports, [[1, 'global', GLOBAL, 2], [1, 'faction', 'fighters guild', 1]]);
});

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

// OT3-877 (s490): the server refused B's stage, but B's engine kept B6_YnglingHort 70 for A's kill
// (the refusal never reached B's client, unlike a refused global). It now goes back to B's own
// stage (an authorised move down), or 0 when B's character never had the quest.
test('enforce: the bystander\'s engine is told its own stage back (regress); the killer, observe and an unchanged stage are not', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2), c = h.add(3);
  h.docs.set('c3', { globals: { [GLOBAL]: 0 } }); // C never had the quest
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  bothReport(h, a, b, c);
  assert.deepEqual(sentOf(b, 'JournalEntry'), [{ questId: QUEST, index: 10, regress: true }], 'B goes back to 10');
  assert.deepEqual(sentOf(c, 'JournalEntry'), [{ questId: QUEST, index: 0, regress: true }], 'C goes back to "never started"');
  assert.equal(h.docs.get('c3')?.journal?.[QUEST], undefined, 'and C stores nothing');
  assert.equal(sentOf(a, 'JournalEntry').length, 0, 'the killer is never corrected');
  // B's stored stage in another case is still B's.
  const k = harness('enforce');
  const ka = k.add(1), kb = k.add(2);
  k.docs.set('c2', { journal: { [QUEST.toUpperCase()]: 15 }, globals: { [GLOBAL]: 0 } });
  k.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: ka.id });
  bothReport(k, kb);
  assert.deepEqual(sentOf(kb, 'JournalEntry'), [{ questId: QUEST, index: 15, regress: true }]);
  const o = harness('observe');
  const oa = o.add(1), ob = o.add(2);
  o.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: oa.id });
  bothReport(o, ob);
  assert.equal(sentOf(ob, 'JournalEntry').length, 0, 'observe applies the report: nothing to correct');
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

// OT3-616 (s223, bake 9): THE BYSTANDER'S ENGINE KEEPS NO COUNT. A killed four Underworks rats
// with B beside them, both on EB_Pest 20, no party. With the class table off B's engine ran each
// rat's OnDeath ("set RatsKilled to RatsKilled + 1") and reported 1, 2, 3, 4; the server refused
// all four (quest.kill_effect_bystander, mode enforce) and stored nothing. But B's character had
// no stored RatsKilled, the refusal only answered with a STORED value, and B's engine stayed at 4
// ("B's ratskilled moved for A's kill (0 -> 4)"). The next rat B killed itself reported 5, and
// that write was B's own: five rats on B's record for one. A character's value of a global it
// never stored is the content's (global-defaults.json), and the refusal now answers with it.
const COUNTER = 'RatsKilled';
/** A client's engine for one counter global: its copy of the OnDeath script adds one and reports
 *  the new value; a GlobalVarUpdate from the server overwrites it (quests.lua MP_GlobalVarUpdate). */
function counterEngine(h: ReturnType<typeof harness>, p: Player, start = 0) {
  let value = start, seen = 0;
  const take = () => {
    const got = sentOf(p, 'GlobalVarUpdate').filter((b) => b.name === COUNTER);
    if (got.length > seen) value = got[got.length - 1]!.value as number;
    seen = got.length;
  };
  return {
    get value() { take(); return value; },
    onDeath() {
      take();
      value += 1;
      h.quests.handleEvent(p, 'GlobalVarUpdate', ev({ name: COUNTER, value }));
      take();
    },
  };
}
function ratScene(mode: KillEffectMode) {
  const players = new Map<number, Player>();
  const docs = new Map<string, { globals?: Record<string, number> }>();
  const defaults: Record<string, number> = {};
  const peer = fake(99, true);
  players.set(99, peer);
  const kills = new KillEffects({
    mode: () => mode, isKillStage: () => false, isKillGlobal: (a, n) => a === 'rat_telvanni_unique' && n === 'ratskilled',
    playerOf: (id) => players.get(id), sharesKill: () => false, isHuman: (id) => id !== 99,
  });
  const quests = new Quests({
    roster: { get: (id: number) => players.get(id), inWorld: () => [...players.values()], humansInWorld: () => [...players.values()].filter((p) => !p.system) },
    cells: { worldShared: () => ({ globals: {} }), saveShared: () => {}, worldM7: () => ({ time: { daysPassed: 0, hour: 9 } }) },
    players: {
      getCached: (id: string) => docs.get(id),
      update: (id: string, fn: (d: object) => void) => { const d = docs.get(id) ?? {}; fn(d); docs.set(id, d); },
    },
    regressAllowed: () => false, worldGlobals: [], worldPeer: () => peer, allPeers: () => [peer], partyMembers: () => [],
    killEffects: kills,
    globalDefault: (name: string) => defaults[name],
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number) => { const p = fake(id, false, 'vivec, telvanni underworks'); players.set(id, p); docs.set(p.charId, {}); return p; };
  // ActorDeath names the holder (the peer); the peer's `hitters` name who landed the blows.
  const rat = (n: number, hitter: Player, witnesses: Player[], now = Date.now()) =>
    kills.noteKill({ recordId: 'rat_telvanni_unique', cellKey: 'vivec, telvanni underworks', killerId: 99, refKey: `c:44050${n}:1`,
      hitters: [hitter.id], witnesses: witnesses.map((w) => w.id) }, now);
  return { quests, kills, docs, defaults, add, rat };
}

test('enforce: a bystander with no stored value goes back to the content\'s, and its own next kill counts one (s223)', () => {
  const h = ratScene('enforce');
  h.defaults['ratskilled'] = 0;
  const a = h.add(2), b = h.add(3);
  const ea = counterEngine(h as never, a), eb = counterEngine(h as never, b);
  const t0 = Date.now() - 120_000;
  for (let n = 0; n < 4; n++) {
    h.rat(n, a, [a, b], t0 + n * 1500);
    ea.onDeath();
    eb.onDeath();
    assert.equal(eb.value, 0, `rat ${n + 1}: B's engine is sent back to the content's value`);
  }
  assert.equal(ea.value, 4, 'the killer keeps the count');
  assert.equal(h.docs.get('c2')?.globals?.[COUNTER], 4);
  assert.equal(h.docs.get('c3')?.globals?.[COUNTER], undefined, 'nothing was stored for the bystander');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), Array.from({ length: 4 }, () => ({ name: COUNTER, value: 0 })));
  assert.equal(sentOf(a, 'GlobalVarUpdate').length, 0, 'the killer is never corrected');
  // Two minutes later B kills one rat itself: one, not five.
  h.rat(4, b, [a, b]);
  eb.onDeath();
  assert.equal(h.docs.get('c3')?.globals?.[COUNTER], 1, 'B\'s record holds B\'s one rat');
  assert.equal(eb.value, 1);
  // ...and A, standing by this time, is the bystander: back to A's STORED four.
  ea.onDeath();
  assert.equal(ea.value, 4);
  assert.equal(h.docs.get('c2')?.globals?.[COUNTER], 4);
});

test('enforce: a stored value in another case, and a non-zero content value, are what the bystander goes back to', () => {
  const h = ratScene('enforce');
  h.defaults['ratskilled'] = 7; // a countdown that starts at seven
  const a = h.add(2), b = h.add(3), c = h.add(4);
  h.docs.set('c4', { globals: { ratskilled: 2 } }); // stored as the peer's lowercase write named it
  const eb = counterEngine(h as never, b, 7), ec = counterEngine(h as never, c, 2);
  h.rat(0, a, [a, b, c]);
  eb.onDeath();
  ec.onDeath();
  assert.equal(eb.value, 7);
  assert.equal(ec.value, 2, 'the stored value wins over the content\'s, whatever its case');
  assert.equal(h.docs.get('c3')?.globals, undefined);
  assert.deepEqual(h.docs.get('c4')?.globals, { ratskilled: 2 });
});

test('no global-defaults table (an older set): a refused write is still not stored, the engine is not corrected; observe applies it', () => {
  const h = ratScene('enforce');
  const a = h.add(2), b = h.add(3);
  const eb = counterEngine(h as never, b);
  h.rat(0, a, [a, b]);
  eb.onDeath();
  assert.equal(h.docs.get('c3')?.globals?.[COUNTER], undefined);
  assert.equal(sentOf(b, 'GlobalVarUpdate').length, 0);
  assert.equal(eb.value, 1, 'known limit without the table: the engine keeps it until relog');
  // observe (what production runs): counted, and the bystander's count IS stored.
  const o = ratScene('observe');
  o.defaults['ratskilled'] = 0;
  const oa = o.add(2), ob = o.add(3);
  const eo = counterEngine(o as never, ob);
  o.rat(0, oa, [oa, ob]);
  eo.onDeath();
  assert.equal(o.docs.get('c3')?.globals?.[COUNTER], 1, 'observe: the bystander is credited');
  assert.equal(sentOf(ob, 'GlobalVarUpdate').length, 0);
});

test('content table: global-defaults.json is read when the table set has it', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = tmpDir('gd-');
  writeFileSync(join(dir, 'global-defaults.json'), JSON.stringify({ RatsKilled: 0, countdown: 7, broken: 'x' }));
  const ct = await ContentTable.load(tmpDataDir(), dir);
  assert.equal(ct.globalDefaults?.get('ratskilled'), 0);
  assert.equal(ct.globalDefaults?.get('countdown'), 7);
  assert.equal(ct.globalDefaults?.has('broken'), false);
  assert.equal((await ContentTable.load(tmpDataDir(), tmpDir('gd-'))).globalDefaults, undefined, 'no file: no table');
});

// OT3-616 (s445): Dagoth Gares' OnDeath gives `player->AddSpell "Corprus"`. Judged like the stage.
test('allowSpell: the killer\'s and the party\'s; a bystander\'s is counted (observe) or refused (enforce); only the spell the script names', () => {
  const kill = (a: Player) => ({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', hitters: [a.id], witnesses: [1, 2, 3] });
  const h = harness('enforce', [['p1', 'p3']]);
  const a = h.add(1), b = h.add(2), mate = h.add(3), far = h.add(4, '30,30');
  assert.equal(h.kills.allowSpell(b, SPELL), true, 'no death: nothing to judge');
  h.kills.noteKill(kill(a));
  assert.equal(h.kills.allowSpell(a, SPELL), true, 'the killer');
  assert.equal(h.kills.allowSpell(mate, SPELL), true, 'the party member sharing the kill');
  assert.equal(h.kills.allowSpell(b, 'Corprus'), false, 'the bystander (ids are case-insensitive)');
  assert.equal(h.kills.allowSpell(b, 'fire_bite'), true, 'a spell the script does not give');
  assert.equal(h.kills.allowSpell(far, SPELL), true, 'cannot see the death');
  assert.equal(h.kills.allowSpell(h.peer, SPELL), true, 'never the peer');
  h.talking.add(b.id);
  assert.equal(h.kills.allowSpell(b, SPELL), true, 'talking: a bought or taught spell is theirs');
  const o = harness('observe');
  const oa = o.add(1), ob = o.add(2);
  o.kills.noteKill(kill(oa));
  assert.equal(o.kills.allowSpell(ob, SPELL), true, 'observe applies it');
  const off = harness('off');
  const fa = off.add(1), fb = off.add(2);
  off.kills.noteKill(kill(fa));
  assert.equal(off.kills.allowSpell(fb, SPELL), true);
});

test('allowSpell: a replayed death (after the window) is judged for the named spell only; an older table\'s "some spell" only inside the window', () => {
  const t0 = Date.now() - 60_000;
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:9', hitters: [a.id], witnesses: [1, 2] }, t0);
  assert.equal(h.kills.allowSpell(b, SPELL), false, 'a minute later: still not B\'s');
  assert.equal(h.kills.allowSpell(h.relog(a, 7), SPELL), true, 'the killer on a new connection');
  const c = harness('enforce');
  const ca = c.add(1), cb = c.add(2);
  c.kills.noteKill({ recordId: OLD_TABLE_ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:8', hitters: [ca.id], witnesses: [1, 2] });
  assert.equal(c.kills.allowSpell(cb, 'anything'), false, 'in the window: any new spell');
  const c2 = harness('enforce');
  const da = c2.add(1), db = c2.add(2);
  c2.kills.noteKill({ recordId: OLD_TABLE_ACTOR, cellKey: '0,0', killerId: 99, refKey: 'c:8', hitters: [da.id], witnesses: [1, 2] }, t0);
  assert.equal(c2.kills.allowSpell(db, 'anything'), true, 'after it: an unnamed link is too coarse to judge');
});

test('scanner + content table: the spells an OnDeath script adds to the PLAYER, by id (CorprusOnPC); another ref\'s AddSpell is not one', async () => {
  const { analyzeScript } = await import('../tools/scan-quests.mjs' as string) as { analyzeScript: (t: string, g: Set<string>) => { playerSpells: string[]; onDeath: boolean; refWrites: string[]; readsPlayer: string[] } };
  const gares = analyzeScript('begin CorprusOnPC\nshort doOnce\nif ( OnDeath == 1 )\n\tplayer->AddSpell "Corprus"\n\tJournal A2_2_6thHouse 50\nendif\nend', new Set());
  assert.deepEqual(gares.playerSpells, ['corprus']);
  const skaal = analyzeScript('begin w\nif ( OnDeath == 1 )\nPlayer->AddSpell "werewolf blood"\nendif\nend', new Set());
  assert.deepEqual(skaal.playerSpells, ['werewolf blood']);
  const vampire = analyzeScript('begin v\nif ( OnDeath == 1 )\n"some npc"->AddSpell "vampire blood"\nAddSpell ghost_curse\nplayer->AddItem gold_001 1\nendif\nend', new Set());
  assert.deepEqual(vampire.playerSpells, [], 'a spell on another ref or on the script\'s own actor');
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses({
    corprusonpc: { run: 'client', attachedTo: ['Dagoth Gares'], analysis: gares },
    vampirescript: { run: 'client', attachedTo: ['a vampire'], analysis: vampire },
    oldrow: { run: 'client', attachedTo: ['old one'], analysis: { onDeath: true, refWrites: ['addspell'], readsPlayer: ['player-ref'] } },
    notdeath: { run: 'client', attachedTo: ['a teacher'], analysis: { onDeath: false, playerSpells: ['corprus'] } },
  } as never);
  assert.equal(ct.isKillSpell('dagoth gares', 'Corprus'), 'exact');
  assert.equal(ct.isKillSpell('dagoth gares', 'fire_bite'), false);
  assert.equal(ct.isKillSpell('a vampire', 'vampire blood'), false, 'the scanner listed none for the player');
  assert.equal(ct.isKillSpell('old one', 'anything'), 'coarse', 'a table built before the scanner listed them');
  assert.equal(ct.isKillSpell('a teacher', 'corprus'), false, 'not an OnDeath script');
});

// OT3-1063 (finding 036): VampKills is a CHARACTER global (one body's state, backlog #151), and
// the clan lair vampires' OnDeath moves it. The character-global branch stored the write before
// the kill-effect check was reached: B, a Quarra vampire on the clan war, got +1 for A's kill.
test('enforce: a friend\'s kill of a lair vampire does not move the watching vampire\'s VampKills', () => {
  const h = harness('enforce');
  const a = h.add(1), b = h.add(2);
  h.docs.get('c1')!.globals!.VampKills = 2;
  h.docs.get('c2')!.globals!.VampKills = 1;
  h.kills.noteKill({ recordId: VAMP, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'VampKills', value: 3 }));
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: 'VampKills', value: 2 }));
  assert.equal(h.docs.get('c1')?.globals?.VampKills, 3, 'the killer\'s count moves');
  assert.equal(h.docs.get('c2')?.globals?.VampKills, 1, 'the bystander\'s does not');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [{ name: 'VampKills', value: 1 }], 'B\'s engine is told its own count back');
  assert.equal(sentOf(a, 'GlobalVarUpdate').length, 0, 'the killer is never corrected');
});

test('VampKills: observe keeps the bystander\'s write; with no death it is the writer\'s, never relayed', () => {
  const o = harness('observe');
  const a = o.add(1), b = o.add(2);
  o.kills.noteKill({ recordId: VAMP, cellKey: '0,0', killerId: a.id });
  o.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: 'VampKills', value: 1 }));
  assert.equal(o.docs.get('c2')?.globals?.VampKills, 1, 'observe: stored (counted only)');
  const h = harness('enforce');
  const c = h.add(3), d = h.add(4);
  h.quests.handleEvent(c, 'GlobalVarUpdate', ev({ name: 'VampKills', value: 1 }));
  assert.equal(h.docs.get('c3')?.globals?.VampKills, 1, 'no death in the window: the writer\'s own');
  assert.equal(sentOf(d, 'GlobalVarUpdate').length, 0, 'a character global is relayed to nobody');
  assert.equal(sentOf(h.peer, 'GlobalVarUpdate').length, 0, 'not even the peer');
});

// OT3-1063 finding 054: A's dialogue result orders Therana to fight the slave Ra'Zahr (stage 72). No
// human lands a blow, so the death named no fighter and every witness owned it: B, standing in the
// room, took Ra'Zahr's `dead` fact for good. The ordered fight is A's (and A's party's).
test('finding 054: an NPC killed in a fight a character\'s script ordered is that character\'s death', () => {
  const k = new KillEffects({ mode: () => 'observe', isKillStage: () => false, isKillGlobal: () => false,
    sharesKill: (f, p) => f === 1 && p.id === 3, isHuman: (id) => id < 50 }); // 99: the holder, as ActorDeath names it
  const pl = (id: number) => fake(id);
  const t0 = 5_000_000;
  const kill = { recordId: "Ra'Zahr", cellKey: "tel branora, upper tower: therana's chamber", refKey: 'c:357795:0', killerId: 99 };
  assert.deepEqual(k.deathOwners(kill, [pl(1), pl(2)], t0).owners.map((p) => p.id), [1, 2], 'before: nobody fought it, every witness owns it');
  k.noteOrderedFight('c:357797:0', "ra'zahr", 1, t0); // Therana (the ordered attacker) on Ra'Zahr
  const own = k.deathOwners(kill, [pl(1), pl(2), pl(3)], t0 + 20_000);
  assert.deepEqual(own.owners.map((p) => p.id), [1, 3], 'the orderer and their party');
  assert.deepEqual(own.bystanders.map((p) => p.id), [2], 'the friend beside them is a bystander');
  // the ordered attacker's own death in that fight is theirs too
  assert.deepEqual(k.fightersOf({ recordId: 'therana', cellKey: kill.cellKey, refKey: 'c:357797:0' }, t0 + 20_000), [1]);
  // a long fight still counts; past ORDER_MS the order is forgotten
  assert.deepEqual(k.fightersOf(kill, t0 + KillEffects.ORDER_MS), [1]);
  assert.deepEqual(k.fightersOf(kill, t0 + KillEffects.ORDER_MS + 1), []);
  // a human's blow on it adds that human; the death forgets the order
  k.noteOrderedFight('c:357797:0', "ra'zahr", 1, t0);
  assert.deepEqual(k.fightersOf({ ...kill, hitters: [2] }, t0 + 1000).sort(), [1, 2]);
  k.noteKill(kill, t0 + 1000);
  assert.deepEqual(k.fightersOf(kill, t0 + 2000), []);
});

// Finding 136: the fork's stand-down reads the ordered fight of the original: target and orderers.
// Finding 472 (OT3-2003): MS_BattleBots1. Ignatius's own script reads GetDeadCount of his two robots into BotDead / WinLose,
// which his payout lines filter on. A friend who only stood beside the bet held the count and the `dead` facts: BotDead was
// set before they ever bet, so their own bet never ended and he said goodbye for good.
test('finding 472: a robot that dies in the fight a bet ordered is the better\'s own death, not the party\'s', () => {
  const k = new KillEffects({ mode: () => 'observe', isKillStage: () => false, isKillGlobal: () => false,
    sharesKill: (f, p) => f === 1 && p.id === 3, isHuman: (id) => id < 50, ownDeath: (r) => r === 'centurion_sphere_bbot1' });
  const t0 = 5_000_000, house = "mournhold, ignatius flaccus' house";
  const kill = { recordId: 'centurion_sphere_bbot1', cellKey: house, refKey: 'c:8229:1', killerId: 99 };
  k.noteOrderedFight('c:8228:1', 'centurion_sphere_bbot1', 1, t0);
  const own = k.deathOwners(kill, [fake(1), fake(2), fake(3)], t0 + 60_000);
  assert.deepEqual(own.owners.map((p) => p.id), [1], 'the one who bet, not the friend (3) nor the stranger (2)');
  assert.equal(k.tallyCredit(fake(3), kill, t0 + 60_000), false, 'no GetDeadCount for the friend: their own bet still counts');
  assert.equal(k.tallyCredit(fake(1), kill, t0 + 60_000), true);
  // Two friends who both bet each own it.
  k.noteOrderedFight('c:8228:1', 'centurion_sphere_bbot1', 3, t0 + 1000);
  assert.deepEqual(k.deathOwners(kill, [fake(1), fake(3)], t0 + 60_000).owners.map((p) => p.id), [1, 3]);
  // A robot the party fights itself (MS_BattleBots2) is shared as every kill is, ordered or not.
  k.noteKill(kill, t0 + 60_000);
  k.noteOrderedFight('c:8228:1', 'centurion_sphere_bbot1', 1, t0 + 70_000);
  assert.deepEqual(k.deathOwners({ ...kill, hitters: [1] }, [fake(1), fake(2), fake(3)], t0 + 71_000).owners.map((p) => p.id), [1, 3]);
  // An ordered fight on anyone else is still the party's (finding 054).
  k.noteOrderedFight('c:357797:0', "ra'zahr", 1, t0);
  assert.deepEqual(k.deathOwners({ ...kill, recordId: "ra'zahr", refKey: 'c:357795:0' }, [fake(1), fake(2), fake(3)], t0 + 20_000).owners.map((p) => p.id), [1, 3]);
});

test('finding 136: orderedFightOf names the target and the live orderers; a death or ORDER_MS ends it', () => {
  const k = new KillEffects({ mode: () => 'observe', isKillStage: () => false, isKillGlobal: () => false, sharesKill: () => false, isHuman: (id) => id < 50 });
  const t0 = 5_000_000;
  assert.equal(k.orderedFightOf('c:29542:3', t0), undefined);
  k.noteOrderedFight('c:29542:3', 'Falco Galenus', 3, t0);
  assert.deepEqual(k.orderedFightOf('c:29542:3', t0 + 1000), { target: 'falco galenus', by: [3] });
  k.noteOrderedFight('c:29542:3', 'Falco Galenus', 2, t0 + 500);
  assert.deepEqual(k.orderedFightOf('c:29542:3', t0 + 1000)?.by.sort(), [2, 3]);
  assert.deepEqual(k.orderedFightOf('c:29542:3', t0 + KillEffects.ORDER_MS + 100)?.by, [2], 'the older order lapsed');
  assert.equal(k.orderedFightOf('c:29542:3', t0 + KillEffects.ORDER_MS + 1000), undefined);
  k.noteOrderedFight('c:29542:3', 'Falco Galenus', 3, t0);
  k.noteKill({ recordId: 'capiton popillius', cellKey: '-25,19', refKey: 'c:29542:3', killerId: 99 }, t0 + 10);
  assert.equal(k.orderedFightOf('c:29542:3', t0 + 20), undefined, 'a death forgets it');
});

// OT3-1480 (s1221): the peer's copy of the dead actor's script runs OnDeath too, and its write is
// credited to the killer (the causer). The killer's own engine already counted that death: the
// peer's value is an echo, not a second death (huntersdead 12 after 10 hunters, huntercount -1).
test('OT3-1480: the peer\'s OnDeath write of a kill global is not applied to the killer who saw the death', () => {
  const h = harness('observe');
  const a = h.add(1);
  h.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: a.id });
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 1 })); // A's own OnDeath
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 2, charId: a.charId })); // the peer's, from A's 1
  assert.equal(h.docs.get('c1')?.globals?.[GLOBAL], 1, 'one death, counted once');
  assert.deepEqual(sentOf(a, 'GlobalVarUpdate'), [], 'A\'s engine is not handed the peer\'s count');
  // No death behind it (a peer script's own write), another global, a killer in a far cell, mode off: applied.
  const n = harness('observe');
  const na = n.add(1);
  n.quests.handleEvent(n.peer, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 3, charId: na.charId }));
  assert.equal(n.docs.get('c1')?.globals?.[GLOBAL], 3);
  n.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: na.id });
  n.quests.handleEvent(n.peer, 'GlobalVarUpdate', ev({ name: 'other_global', value: 4, charId: na.charId }));
  assert.equal(n.docs.get('c1')?.globals?.other_global, 4);
  const far = harness('observe');
  const fa = far.add(1, '40,40');
  far.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: fa.id });
  far.quests.handleEvent(far.peer, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 5, charId: fa.charId }));
  assert.equal(far.docs.get('c1')?.globals?.[GLOBAL], 5, 'a death A did not see: A\'s engine ran no OnDeath');
  const off = harness('off');
  const oa = off.add(1);
  off.kills.noteKill({ recordId: ACTOR, cellKey: '0,0', killerId: oa.id });
  off.quests.handleEvent(off.peer, 'GlobalVarUpdate', ev({ name: GLOBAL, value: 6, charId: oa.charId }));
  assert.equal(off.docs.get('c1')?.globals?.[GLOBAL], 6);
});

// Finding 190: a guild master's OnDeath raises the killer two ranks with no dialogue and no journal
// write (sjoringScript at Fighters Guild rank >= 7, enoHlaaluScript at Morag Tong 7). The killer's
// own kill is the cause and the two steps are honest; a friend who did not fight it gets no cause.
test('finding 190: the killer\'s OnDeath double PCRaiseRank is plausible; a bystander\'s and a kill-less jump are not', () => {
  const h = harness('observe');
  const a = h.add(1), b = h.add(2);
  for (const id of ['c1', 'c2']) (h.docs.get(id) as { factions?: object }).factions = { 'fighters guild': { rank: 7 } };
  h.kills.noteKill({ recordId: GUILDMASTER, cellKey: '0,0', killerId: a.id });
  for (const p of [a, b]) h.quests.handleEvent(p, 'FactionUpdate', ev({ factionId: 'fighters guild', rank: 9 }));
  type D = { factions?: Record<string, { rank: number }>; factionsUnverified?: Record<string, number> };
  const da = h.docs.get('c1') as D, db = h.docs.get('c2') as D;
  assert.equal(da.factions?.['fighters guild']?.rank, 9);
  assert.equal(da.factionsUnverified, undefined, 'the killer\'s two ranks were marked unverified');
  assert.deepEqual(db.factionsUnverified, { 'fighters guild': 7 }, 'the bystander\'s jump is still marked');
  // Three steps are never a kill's, and with no kill a two-step rise is still marked.
  const k = harness('observe');
  const c = k.add(3);
  (k.docs.get('c3') as { factions?: object }).factions = { 'fighters guild': { rank: 7 } };
  k.quests.handleEvent(c, 'FactionUpdate', ev({ factionId: 'fighters guild', rank: 9 }));
  assert.deepEqual((k.docs.get('c3') as D).factionsUnverified, { 'fighters guild': 7 }, 'no kill: still unverified');
  k.kills.noteKill({ recordId: GUILDMASTER, cellKey: '0,0', killerId: c.id });
  k.quests.handleEvent(c, 'FactionUpdate', ev({ factionId: 'fighters guild', rank: 12 }));
  assert.deepEqual((k.docs.get('c3') as D).factionsUnverified, { 'fighters guild': 7 }, 'a three-step rise from a kill is still marked');
});
