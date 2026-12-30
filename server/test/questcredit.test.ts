// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE WORLD, OWN CAMPAIGNS (OT3-31). There is no world owner: every player's deeds advance
// their OWN journal and globals, and nobody is ever shown a borrowed campaign.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Quests, presentForCredit, PARTY_CREDIT_AFK_MS } from '../src/core/quests';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';
// @ts-expect-error -- an untyped .mjs tool
import { parseScript, choicesAndChains, sleepStages, bodyStateStages, teleportStages, handOnBlocker, ownEngineStages, clockStages } from '../tools/scan-quests.mjs';
import { buildEffectTables } from '../src/phase/effectcheck';

type Sent = { name: string; body: Record<string, unknown> };

function harness(opts: { worldGlobals?: string[]; maps?: (q: string, i: number) => readonly string[] | undefined; party?: string[]; busy?: string[]; unwritten?: (q: string, i: number) => boolean; pick?: (q: string, i: number) => boolean; rule?: 'adjacent' | 'any'; stages?: Record<string, number[]>; alt?: (q: string, a: number, b: number) => boolean; otherEnding?: (q: string, a: number, b: number) => boolean; topics?: (q: string, i: number) => readonly string[] | undefined; standing?: (q: string, i: number) => { rep: Record<string, number>; raise: readonly string[]; join?: readonly string[] } | undefined; globals?: (q: string, i: number) => { set: Record<string, number>; add: Record<string, number> } | undefined; finishing?: (q: string, i: number) => boolean; choice?: (q: string, i: number) => boolean; dream?: (q: string, i: number) => boolean; body?: (q: string, i: number) => boolean; journey?: (q: string, i: number) => boolean; clock?: (q: string, i: number) => string | undefined; between?: (q: string, a: number, b: number) => boolean; continues?: (q: string, a: number, b: number) => boolean; items?: (q: string, i: number) => Readonly<Record<string, number>> | undefined; spells?: (q: string, i: number) => { add: string[]; remove: string[] } | undefined; writers?: (q: string, i: number) => readonly string[] | undefined; locals?: (q: string, i: number) => readonly string[] | undefined; scripts?: (q: string, i: number) => readonly string[] | undefined; regress?: boolean } = {}) {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const list: Player[] = [];
  const sent = new Map<string, Sent[]>();
  const helped: string[] = [];
  const given: Array<[string, string, number]> = [];
  const spelled: Array<[string, string[], string[]]> = [];

  const add = (acct: string, cellKey = '0,0'): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = {
      id: list.length + 1,
      name: acct,
      accountKey: acct,
      charId: acct,
      rank: 0,
      inWorld: true,
      cellKey,
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: b }) },
    } as unknown as Player;
    list.push(p);
    return p;
  };

  const roster = {
    inWorld: () => list.filter((p) => p.inWorld),
    activeForAccount: (a: string) => list.find((p) => p.accountKey === a),
  } as unknown as Roster;
  const quests = new Quests({
    roster,
    cells,
    players,
    regressAllowed: () => opts.regress === true,
    ...(opts.party ? { partyMembers: (a: string) => (opts.party!.includes(a) ? opts.party! : [a]) } : {}),
    ...(opts.worldGlobals ? { worldGlobals: opts.worldGlobals } : {}),
    ...(opts.busy ? { busyOf: (p: Player) => opts.busy!.includes(p.accountKey) } : {}),
    helperReward: (_w: Player, h: Player) => void helped.push(h.accountKey),
    ...(opts.rule ? { partyCreditRule: () => opts.rule! } : {}),
    ...(opts.stages ? { questStages: (q: string) => opts.stages![q] } : {}),
    ...(opts.alt ? { alternativeStages: opts.alt } : {}),
    ...(opts.topics ? { stageTopics: opts.topics } : {}),
    ...(opts.maps ? { stageMaps: opts.maps } : {}),
    ...(opts.standing ? { stageStanding: opts.standing, factionRanks: (f: string) => (f === 'blades' ? 9 : 10) } : {}),
    ...(opts.globals ? { stageGlobals: opts.globals } : {}),
    ...(opts.finishing ? { finishingStage: opts.finishing } : {}),
    ...(opts.choice ? { choiceStage: opts.choice } : {}),
    ...(opts.dream ? { dreamStage: opts.dream } : {}),
    ...(opts.body ? { bodyStage: opts.body } : {}),
    ...(opts.journey ? { journeyStage: opts.journey } : {}),
    ...(opts.unwritten ? { unwrittenStage: opts.unwritten } : {}),
    ...(opts.pick ? { pickStage: opts.pick } : {}),
    ...(opts.clock ? { clockStage: opts.clock } : {}),
    ...(opts.between ? { choiceBetween: opts.between } : {}),
    ...(opts.otherEnding ? { otherEnding: opts.otherEnding } : {}),
    ...(opts.continues ? { endingContinues: opts.continues } : {}),
    ...(opts.spells ? { stageSpells: opts.spells, creditSpells: (m: Player, a: readonly string[], r: readonly string[]) => void spelled.push([m.accountKey, [...a], [...r]]) } : {}),
    ...(opts.items ? { stageItems: opts.items, creditItem: (m: Player, item: string, n: number) => void given.push([m.accountKey, item, n]) } : {}),
    ...(opts.writers ? { stageWriters: opts.writers } : {}),
    ...(opts.locals ? { stageLocals: opts.locals } : {}),
    ...(opts.scripts ? { stageScripts: opts.scripts } : {}),
  });

  return {
    quests, players, add, helped, given, spelled,
    events: (acct: string, name: string) => (sent.get(acct) ?? []).filter((e) => e.name === name),
    journalOf: (acct: string) => players.getCached(acct)?.journal ?? {},
    setJournal: (acct: string, questId: string, idx: number) =>
      players.update(acct, (d) => { (d.journal ??= {})[questId] = idx; }),
    close: async () => { await players.close(); await cells.close(); },
  };
}

const entry = (questId: string, index: number) =>
  new Map<string, unknown>([['questId', questId], ['index', index]]) as never;

/** The bodies without the name of each credit (finding 1385), which every one has. */
const unnamed = (events: { body: unknown }[]) => events.map(({ body }) => {
  const { add: { k, ...add }, ...rest } = body as { add: Record<string, unknown> };
  assert.equal(typeof k, 'string');
  return { ...rest, add };
});

test("a player's deed advances their own log, and nobody else's", async () => {
  const w = harness();
  w.add('alice');
  const bob = w.add('bob');
  w.setJournal('alice', 'MQ', 10);
  w.quests.handleEvent(bob, 'JournalEntry', entry('MQ', 20));
  assert.equal(w.journalOf('bob').MQ, 20, "bob's own campaign advanced");
  assert.equal(w.journalOf('alice').MQ, 10, "alice's campaign is untouched by bob's deed");
  assert.equal(w.events('alice', 'JournalEntry').length, 0, 'nor is it relayed to her (OT3-51)');
  await w.close();
});

// Backlog 335: a relog replays the whole journalLog through the engine. A regress to a stage
// the log already holds is a replay: no doc write, no relay.
test('replaying a 3-stage log after a relog writes nothing and relays nothing', async () => {
  const w = harness();
  const alice = w.add('alice');
  w.add('bob');
  for (const i of [10, 20, 30]) w.quests.handleEvent(alice, 'JournalEntry', entry('MQ', i));
  assert.equal(w.journalOf('alice').MQ, 30);
  const before = JSON.stringify(w.players.getCached('alice'));
  const relayed = w.events('bob', 'JournalEntry').length;
  w.quests.sendJournalSync(alice); // the relog's sync opens the replay window (1.7.1)
  for (const i of [10, 20]) w.quests.handleEvent(alice, 'JournalEntry', entry('MQ', i));
  assert.equal(JSON.stringify(w.players.getCached('alice')), before, 'zero JournalEntry writes');
  assert.equal(w.journalOf('alice').MQ, 30, 'the campaign did not rewind');
  assert.equal(w.events('bob', 'JournalEntry').length, relayed, 'others do not see the index bounce');
  await w.close();
});

test('a lagging client cannot rewind its own campaign', async () => {
  const w = harness();
  const bob = w.add('bob');
  w.quests.handleEvent(bob, 'JournalEntry', entry('MQ', 40));
  w.quests.handleEvent(bob, 'JournalEntry', entry('MQ', 20)); // stale client
  assert.equal(w.journalOf('bob').MQ, 40);
  await w.close();
});

const gvar = (name: string, value: number) =>
  new Map<string, unknown>([['name', name], ['value', value]]) as never;

test("a player's quest GLOBALS land on their own character", async () => {
  const w = harness();
  w.add('alice');
  const bob = w.add('bob');
  w.quests.handleEvent(bob, 'GlobalVarUpdate', gvar('FreedSlavesCounter', 7));
  assert.equal(w.players.getCached('bob')?.globals?.FreedSlavesCounter, 7);
  assert.equal(w.players.getCached('alice')?.globals?.FreedSlavesCounter, undefined);
  await w.close();
});

test('JournalSync shows each player their own log and never a borrowed one', async () => {
  const w = harness();
  const alice = w.add('alice');
  const bob = w.add('bob');
  w.setJournal('alice', 'MQ', 30);
  w.setJournal('bob', 'SIDE', 5);
  w.quests.sendJournalSync(alice);
  w.quests.sendJournalSync(bob);
  const shown = w.events('bob', 'JournalSync')[0]?.body;
  assert.equal('borrowed' in (shown ?? {}), false, 'the borrowed flag is gone (OT3-298)');
  assert.equal((shown?.quests as Record<string, number>).MQ, undefined, "bob is not shown alice's campaign");
  assert.equal((w.events('alice', 'JournalSync')[0]?.body.quests as Record<string, number>).MQ, 30);
  await w.close();
});

// OT3-90: party credit. Co-present, active, already-on-the-quest, behind: those members advance.
test('party credit reaches co-present active members on the quest, and only forward (OT3-90)', async () => {
  const w = harness({ party: ['lead', 'near', 'afk', 'far', 'fresh', 'ahead'] });
  const now = Date.now();
  const lead = w.add('lead', '0,0');
  const near = w.add('near', '1,0');
  const afk = w.add('afk', '0,0');
  const far = w.add('far', '5,5');
  const fresh = w.add('fresh', '0,0');
  const ahead = w.add('ahead', '0,0');
  for (const p of [near, far, fresh, ahead]) (p as { lastInputAt?: number }).lastInputAt = now;
  (afk as { lastInputAt?: number }).lastInputAt = now - 10 * 60_000;
  for (const a of ['lead', 'near', 'afk', 'far']) w.setJournal(a, 'MQ', 10);
  w.setJournal('ahead', 'MQ', 40);
  w.quests.handleEvent(lead, 'JournalEntry', entry('MQ', 20));
  assert.equal(w.journalOf('lead').MQ, 20);
  assert.equal(w.journalOf('near').MQ, 20, 'co-present (visible cell) member credited');
  assert.equal(w.events('near', 'JournalEntry').length, 1, 'and their client hears it');
  assert.equal(w.journalOf('afk').MQ, 10, 'AFK member not credited');
  assert.equal(w.journalOf('far').MQ, 10, 'far member not credited');
  assert.equal(w.journalOf('fresh').MQ, undefined, 'never started the quest: not eligible');
  assert.equal(w.journalOf('ahead').MQ, 40, 'a member past the stage keeps theirs');
  // near's client echoes the relayed entry: a no-op, and no ping-pong back to lead.
  w.quests.handleEvent(near, 'JournalEntry', entry('MQ', 20));
  assert.equal(w.events('lead', 'JournalEntry').length, 0);
  await w.close();
});

// OT3-90/105: presence for credit is not only movement input. A member reading a conversation,
// in a menu or sorting a chest sends no PlayerInput; they are at the keyboard all the same.
test('presentForCredit: input, keyboard-only events, busy and talking count; silence does not', () => {
  const now = 1_000_000_000;
  const old = now - PARTY_CREDIT_AFK_MS - 1;
  assert.equal(presentForCredit({ lastInputAt: now }, now), true, 'fresh input');
  assert.equal(presentForCredit({ lastInputAt: old }, now), false, 'stale input, nothing else');
  assert.equal(presentForCredit({}, now), false, 'never pressed anything');
  assert.equal(presentForCredit({ lastInputAt: old, lastActivityAt: now - 60_000 }, now), true, 'a dialogue line / menu edge a minute ago');
  assert.equal(presentForCredit({ lastInputAt: old, lastActivityAt: old }, now), false, 'both stale: AFK');
  assert.equal(presentForCredit({ lastInputAt: old }, now, { busy: true }), true, 'in a menu right now');
  assert.equal(presentForCredit({}, now, { talking: true }), true, 'in a conversation right now');
  assert.equal(presentForCredit({ lastInputAt: old }, now, { busy: false, talking: false }), false);
});

test('a party member in a menu or a dialogue still gets party credit and helper gold (OT3-90/91/105)', async () => {
  const w = harness({ party: ['lead', 'menu', 'reader', 'helper', 'gone'], busy: ['menu', 'helper'] });
  const now = Date.now();
  const stale = now - 10 * 60_000;
  const lead = w.add('lead', '0,0');
  const menu = w.add('menu', '0,0');     // no input for 10 min, but in the inventory right now
  const reader = w.add('reader', '0,0'); // no input for 10 min, read a dialogue line a minute ago
  const helper = w.add('helper', '0,0'); // not on the quest, in a menu: helper gold
  const gone = w.add('gone', '0,0');     // walked away: nothing for 10 min
  (lead as { lastInputAt?: number }).lastInputAt = now;
  for (const p of [menu, reader, helper, gone]) (p as { lastInputAt?: number }).lastInputAt = stale;
  (reader as { lastActivityAt?: number }).lastActivityAt = now - 60_000;
  (gone as { lastActivityAt?: number }).lastActivityAt = stale;
  for (const a of ['lead', 'menu', 'reader', 'gone']) w.setJournal(a, 'MQ', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('MQ', 20));
  assert.equal(w.journalOf('menu').MQ, 20, 'a member busy in a menu is credited');
  assert.equal(w.journalOf('reader').MQ, 20, 'a member reading dialogue (recent keyboard-only event) is credited');
  assert.equal(w.journalOf('gone').MQ, 10, 'a member silent for 10 min is still AFK');
  assert.deepEqual(w.helped, ['helper'], 'helper gold reaches the busy helper, not the AFK one');
  await w.close();
});

// OT3-278: skipped stages. 'adjacent' credits only the member one stage behind.
test("party credit 'adjacent': a member one stage behind is moved up; two behind is told to catch up and paid as a helper", async () => {
  const w = harness({ party: ['alice', 'bob', 'carol'], rule: 'adjacent', stages: { mq: [10, 20, 30, 40] } });
  const alice = w.add('alice');
  for (const p of [w.add('bob'), w.add('carol')]) (p as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('alice', 'MQ', 20); w.setJournal('bob', 'MQ', 20); w.setJournal('carol', 'MQ', 10);
  w.quests.handleEvent(alice, 'JournalEntry', entry('MQ', 30));
  assert.equal(w.journalOf('bob').MQ, 30, 'one stage behind: credited');
  assert.equal(w.journalOf('carol').MQ, 10, 'stage 20 would be skipped: not credited');
  assert.deepEqual(w.helped, ['carol']);
  assert.ok(w.events('carol', 'ChatMessage').some((e) => String(e.body.text).includes('Catch up')));
  await w.close();
});

// Finding 471 (OT3-1960): the gap was read off the quest's whole stage list. TR_Bamz reports to the Palace (12) or to the
// Temple (15, 17), then goes on to 50; TR_DBAttack lists a 40 nothing in the game writes. Two friends side by side at the
// writer's stage were "two behind", told to catch up and never credited again. What the writer did not pass is no step.
test("party credit 'adjacent': a member who stood where the writer stood skips nothing the writer did not (finding 471)", async () => {
  const w = harness({ party: ['a', 'beside', 'past', 'behind', 'dreamer'], rule: 'adjacent', stages: { tr_bamz: [10, 12, 15, 17, 50, 100], dreamy: [1, 5, 10], late: [10, 20, 30] },
    dream: (q, i) => q === 'dreamy' && i === 5 });
  const a = w.add('a');
  for (const n of ['beside', 'past', 'behind', 'dreamer']) (w.add(n) as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('a', 'TR_Bamz', 12); w.setJournal('beside', 'TR_Bamz', 12); w.setJournal('past', 'TR_Bamz', 15); w.setJournal('behind', 'TR_Bamz', 10);
  w.quests.handleEvent(a, 'JournalEntry', entry('TR_Bamz', 50));
  assert.equal(w.journalOf('beside').TR_Bamz, 50, 'at 12 like the writer: credited');
  assert.equal(w.journalOf('past').TR_Bamz, 50, 'at 15, past where the writer stood: 17 was no step of the writer either');
  assert.equal(w.journalOf('behind').TR_Bamz, 10, 'at 10 the writer\'s own 12 would be skipped: refused, as decided');
  assert.equal(w.events('beside', 'ChatMessage').length, 0, 'nobody who stood beside the writer is told to catch up');
  assert.ok(w.events('behind', 'ChatMessage').some((e) => String(e.body.text).includes('Catch up')));
  // A stage that is always the member's own stays theirs, whoever jumped it.
  w.setJournal('a', 'Dreamy', 1); w.setJournal('dreamer', 'Dreamy', 1);
  w.quests.handleEvent(a, 'JournalEntry', entry('Dreamy', 10));
  assert.equal(w.journalOf('dreamer').Dreamy, 1, 'the dream at 5 is not jumped for them');
  // A writer who had no stage of the quest proves nothing about the steps between: the stage list decides.
  w.setJournal('beside', 'Late', 10);
  w.quests.handleEvent(a, 'JournalEntry', entry('Late', 30));
  assert.equal(w.journalOf('beside').Late, 10, 'the writer never stood at 10: 20 is still a skipped step');
  await w.close();
});

// Finding 473: MS_BattleBots1. Ignatius asks "a wager?" (no: 90, the end), then which robot, then how much (60, 70, 80 follow).
// The writer who declines jumped past the wager's own ending; 471 alone handed the friend beside them the refusal.
test("party credit 'adjacent': a jump past another answer's ending is the writer's own ending (finding 473)", async () => {
  const w = harness({ party: ['a', 'beside'], rule: 'adjacent', stages: { ms_battlebots1: [1, 10, 20, 60, 70, 80, 90, 100] },
    otherEnding: (q, x, y) => q === 'ms_battlebots1' && [60, 90].includes(x) && [60, 90].includes(y) && x !== y });
  const a = w.add('a');
  (w.add('beside') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('a', 'MS_BattleBots1', 20); w.setJournal('beside', 'MS_BattleBots1', 20);
  w.quests.handleEvent(a, 'JournalEntry', entry('MS_BattleBots1', 90));
  assert.equal(w.journalOf('beside').MS_BattleBots1, 20, 'the friend may still bet');
  assert.deepEqual(w.helped, ['beside']);
  assert.equal(w.events('beside', 'ChatMessage').length, 0, 'they are not behind: nobody tells them to catch up');
  // The bet itself, won: 60 is a stage by the way there, not another ending of the same question.
  w.setJournal('a', 'MS_BattleBots1', 20);
  w.quests.handleEvent(a, 'JournalEntry', entry('MS_BattleBots1', 80));
  assert.equal(w.journalOf('beside').MS_BattleBots1, 80);
  await w.close();
});

// OT3-1463 (s1162 on 2cdbf4ea, 91d737a5 x2): BILL_MT_WritSaren's OnDeath writes MT_WritSaren 80
// (the kill was seen) OR 90 (unseen). A's unseen kill reached 90 and B, in the party at 10 holding
// the same writ, was refused as "skipping 80" (quest.party_credit_gap), so B could never hand in
// and Eno never offered B the next writ. 80 is the other arm of the same if/else, not a step.
test("party credit 'adjacent': the other arm of the same script if/else is not a skipped stage (OT3-1463)", async () => {
  const script = ['Begin BILL_MT_WritSaren', 'short CL1', 'short CL2',
    'if ( OnDeath == 1 )', '\tif ( GetJournalIndex MT_WritSaren > 0 )', '\t\tset CL2 to GetPCCrimeLevel',
    '\t\tif ( CL2 > CL1 )', '\t\t\tPlayer->Journal MT_WritSaren 80', '\t\telse', '\t\t\tPlayer->Journal MT_WritSaren 90',
    '\t\tendif', '\tendif', 'endif', 'End'].join('\n');
  const parsed = parseScript(script);
  assert.deepEqual(parsed.alternatives, [{ quest: 'mt_writsaren', a: 80, b: 90 }]);
  assert.deepEqual(parseScript('Begin x\nJournal q 10\nJournal q 20\nEnd').alternatives, [], 'two writes in one block are a sequence');
  const tables = buildEffectTables({}, { mt_writsaren: { stages: [10, 80, 90, 100, 110], alternatives: [[80, 90]] } });
  const w = harness({ party: ['a', 'b', 'c'], rule: 'adjacent', stages: { mt_writsaren: [10, 80, 90, 100, 110] },
    alt: (q, x, y) => tables.stageAlternatives.get(q)?.has(`${x}:${y}`) === true });
  const a = w.add('a');
  for (const p of [w.add('b'), w.add('c')]) (p as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('a', 'MT_WritSaren', 10); w.setJournal('b', 'MT_WritSaren', 10); w.setJournal('c', 'MT_WritSaren', 10);
  w.quests.handleEvent(a, 'JournalEntry', entry('MT_WritSaren', 90));
  assert.equal(w.journalOf('b').MT_WritSaren, 90, 'B shares the unseen kill');
  // A sequence is still guarded: 100 follows 80 (the seen kill's hand-in); from 10 it skips 80.
  w.setJournal('c', 'MT_WritSaren', 10);
  w.quests.handleEvent(a, 'JournalEntry', entry('MT_WritSaren', 100));
  assert.equal(w.journalOf('c').MT_WritSaren, 10, '10 -> 100 still skips 80/90');
  await w.close();
});

test("party credit 'any' (or no stage table) keeps the old copy-forward", async () => {
  for (const opts of [{ rule: 'any' as const, stages: { mq: [10, 20, 30] } }, { rule: 'adjacent' as const }]) {
    const w = harness({ party: ['alice', 'carol'], ...opts });
    const alice = w.add('alice'); (w.add('carol') as { lastInputAt?: number }).lastInputAt = Date.now();
    w.setJournal('alice', 'MQ', 20); w.setJournal('carol', 'MQ', 10);
    w.quests.handleEvent(alice, 'JournalEntry', entry('MQ', 30));
    assert.equal(w.journalOf('carol').MQ, 30);
    await w.close();
  }
});

// OT3-90 step 12 gate: a party of four (one ahead, one behind, one who never started the quest,
// one outside the faction, so never on its quests) runs ten quests; every journal and every
// helper payout matches the expected table.
test('step 12 gate: party of 4 over 10 quests, journals and helper rewards match the table', async () => {
  const stages = [10, 20, 30, 40];
  const quests = Array.from({ length: 10 }, (_, i) => `Q${i}`);
  const st: Record<string, number[]> = {};
  for (const q of quests) st[q.toLowerCase()] = stages;
  const w = harness({ party: ['lead', 'ahead', 'behind', 'fresh', 'outsider'], rule: 'adjacent', stages: st });
  const lead = w.add('lead');
  for (const a of ['ahead', 'behind', 'fresh', 'outsider']) (w.add(a) as { lastInputAt?: number }).lastInputAt = Date.now();
  const factionQuests = new Set(quests.slice(5)); // the outsider is not in this faction: never on these
  for (const q of quests) {
    w.setJournal('lead', q, 20);
    w.setJournal('ahead', q, 40);
    w.setJournal('behind', q, 10); // two stages short of the leader's step: skipped stage 20
    if (!factionQuests.has(q)) w.setJournal('outsider', q, 20); // main quests: on them, one stage behind
  }
  for (const q of quests) w.quests.handleEvent(lead, 'JournalEntry', entry(q, 30));
  for (const q of quests) {
    assert.equal(w.journalOf('lead')[q], 30, `${q} lead`);
    assert.equal(w.journalOf('ahead')[q], 40, `${q} ahead keeps theirs`);
    assert.equal(w.journalOf('behind')[q], 10, `${q} behind is not moved over a skipped stage`);
    assert.equal(w.journalOf('fresh')[q], undefined, `${q} never started: no entry`);
    assert.equal(w.journalOf('outsider')[q], factionQuests.has(q) ? undefined : 30, `${q} outsider`);
  }
  assert.equal(w.helped.filter((a) => a === 'behind').length, 10, 'one helper payout per quest for the member who must catch up');
  // a member who is ahead, never started or is outside the faction is paid as a helper instead (OT3-91)
  assert.equal(w.helped.filter((a) => a === 'ahead').length, 10);
  assert.equal(w.helped.filter((a) => a === 'fresh').length, 10);
  assert.equal(w.helped.filter((a) => a === 'outsider').length, 5);
  await w.close();
});

// OT3-660 (s198, release sweep 5): kc-a's client reported ms_lookout 50, a stage the quest does
// not have (10 20 30 40 100), and party credit copied it into kc-c's journal (the 'adjacent'
// rule sees no listed stage between 40 and 50); kc-c's engine then failed "unknown journal index".
test('party credit copies no stage the quest does not have; a real one still goes through (OT3-660)', async () => {
  const w = harness({ party: ['lead', 'mate'], rule: 'adjacent', stages: { ms_lookout: [10, 20, 30, 40, 100] } });
  const lead = w.add('lead');
  const mate = w.add('mate');
  (mate as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'ms_lookout', 40);
  w.setJournal('mate', 'ms_lookout', 40);
  w.quests.handleEvent(lead, 'JournalEntry', entry('ms_lookout', 50));
  assert.equal(w.journalOf('lead').ms_lookout, 50, "the writer's own journal is theirs (nothing to share)");
  assert.equal(w.journalOf('mate').ms_lookout, 40, 'the made-up stage was copied to the partner');
  assert.equal(w.events('mate', 'JournalEntry').length, 0, "the partner's client was sent it");
  assert.deepEqual(w.helped, [], 'and no helper gold for it');
  w.quests.handleEvent(lead, 'JournalEntry', entry('ms_lookout', 100));
  assert.equal(w.journalOf('mate').ms_lookout, 100, 'a real stage is still credited');
  assert.equal(w.events('mate', 'JournalEntry').length, 1);
  await w.close();
});

// OT3-1063 (finding 085): EB_Express 20 is written by Dalam Gavyn's dialogue with
// AddTopic "delivery for Llaalam Dredil" in the same result. A party member credited the stage
// never heard that dialogue: their journal sent them to Llaalam Dredil, who had nothing to say.
test('party credit hands on the topics the stage\'s own dialogue adds (finding 085)', async () => {
  const result = ['Journal "EB_Express" 20', 'AddTopic "delivery for Llaalam Dredil"', 'if ( GetJournalIndex EB_Express >= 30 )',
    '\tAddTopic "later topic"', 'endif'].join('\n');
  const parsed = parseScript(result);
  assert.deepEqual(parsed.topics, [{ quest: 'eb_express', index: 20, topic: 'delivery for llaalam dredil' }],
    'only the AddTopic in the Journal\'s own block');
  const tables = buildEffectTables({}, { eb_express: { stages: [10, 20, 30], topics: { 20: ['delivery for llaalam dredil'] } } });
  assert.deepEqual(tables.stageTopics?.get('eb_express:20'), ['delivery for llaalam dredil']);
  const w = harness({ party: ['lead', 'mate', 'far'], rule: 'adjacent', stages: { eb_express: [10, 20, 30] },
    topics: (q, i) => tables.stageTopics?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('far', '9,9') as { lastInputAt?: number }).lastInputAt = Date.now();
  for (const a of ['lead', 'mate', 'far']) w.setJournal(a, 'EB_Express', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('EB_Express', 20));
  assert.equal(w.journalOf('mate').EB_Express, 20);
  assert.deepEqual(w.players.getCached('mate')?.topics, ['delivery for llaalam dredil'], 'kept on the member\'s doc');
  assert.deepEqual(w.events('mate', 'TopicsLearned').map((e) => e.body.topics), [['delivery for llaalam dredil']]);
  assert.equal(w.events('far', 'TopicsLearned').length, 0, 'a member not credited learns nothing');
  assert.equal(w.events('lead', 'TopicsLearned').length, 0, 'the writer learned it from their own dialogue');
  assert.equal(w.players.getCached('far')?.topics, undefined);
  await w.close();
});

// Finding 558 (OT3-2133): "I have marked it on your map" was said to the friend who asked. The member
// credited the stage has the same journal and stood beside them: their map gets the mark too.
test('party credit hands on the places the stage\'s line marks on the map (finding 558)', async () => {
  const w = harness({ party: ['lead', 'mate', 'far'], rule: 'adjacent', stages: { b7_telvannibook: [1, 50] },
    maps: (q, i) => (q === 'b7_telvannibook' && i === 50 ? ['tel aruhn', 'tel vos'] : undefined) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('far', '9,9') as { lastInputAt?: number }).lastInputAt = Date.now();
  for (const a of ['lead', 'mate', 'far']) w.setJournal(a, 'B7_TelvanniBook', 1);
  w.players.update('mate', (d) => { d.mapShown = ['tel vos']; }, 'now');
  w.quests.handleEvent(lead, 'JournalEntry', entry('B7_TelvanniBook', 50));
  assert.deepEqual(w.players.getCached('mate')?.mapShown, ['tel vos', 'tel aruhn'], 'kept on the member\'s doc, each once');
  assert.deepEqual(w.events('mate', 'MapShown').map((e) => e.body.names), [['tel aruhn', 'tel vos']]);
  assert.equal(w.events('far', 'MapShown').length + w.events('lead', 'MapShown').length, 0, 'nobody else\'s map');
  assert.equal(w.players.getCached('far')?.mapShown, undefined);
  await w.close();
});

// OT3-1063 (finding 086): FG_SilenceMagistrate 100 is written by the guild's dialogue with
// ModPCFacRep 10 beside it; the Blades' A1_4_MuzgobInformant 25 with PCRaiseRank. A party member
// credited the stage had the quest closed in their journal without the guild's reward, and the
// giver never offers it again.
test('party credit hands on the faction standing the stage gives (finding 086)', async () => {
  const parsed = parseScript(['Journal FG_SilenceMagistrate 100', 'ModPCFacRep 10 "Fighters Guild"', 'ModPCFacRep 2', 'PCRaiseRank',
    'if ( PCRank < 3 )', '\tModPCFacRep 50', 'endif'].join('\n'));
  assert.deepEqual(parsed.standing, [{ quest: 'fg_silencemagistrate', index: 100, rep: [['fighters guild', 10], [null, 2]], raise: [null], join: [] }],
    'only the block of the Journal');
  const tables = buildEffectTables({}, {
    fg_silencemagistrate: { stages: [10, 100], standing: { 100: { rep: { 'fighters guild': 10 } } } },
    a1_4_muzgobinformant: { stages: [20, 25], standing: { 25: { raise: ['blades'] } } },
  });
  assert.deepEqual(tables.stageStanding?.get('fg_silencemagistrate:100'), { rep: { 'fighters guild': 10 }, raise: [] });
  const w = harness({ party: ['lead', 'mate', 'out'], rule: 'adjacent',
    stages: { FG_SilenceMagistrate: [10, 100], fg_silencemagistrate: [10, 100], a1_4_muzgobinformant: [20, 25] },
    standing: (q, i) => tables.stageStanding?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('out') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.players.update('mate', (d) => { d.factions = { 'fighters guild': { rank: 3, reputation: 20 }, blades: { rank: 4 } }; }, 'now');
  w.players.update('out', (d) => { d.factions = { 'fighters guild': { rank: 2, reputation: 5, expelled: true }, blades: { rank: 9 } }; }, 'now');
  for (const a of ['lead', 'mate', 'out']) { w.setJournal(a, 'FG_SilenceMagistrate', 10); w.setJournal(a, 'A1_4_MuzgobInformant', 20); }
  w.quests.handleEvent(lead, 'JournalEntry', entry('FG_SilenceMagistrate', 100));
  assert.equal(w.journalOf('mate').FG_SilenceMagistrate, 100);
  assert.deepEqual(w.players.getCached('mate')?.factions?.['fighters guild'], { rank: 3, reputation: 30 });
  assert.deepEqual(unnamed(w.events('mate', 'FactionUpdate')), [{ factionId: 'fighters guild', rank: 3, reputation: 30, add: { q: 'fg_silencemagistrate', i: 100, rank: 0, reputation: 10, max: 10 } }]);
  assert.deepEqual(w.players.getCached('out')?.factions?.['fighters guild'], { rank: 2, reputation: 15, expelled: true }, 'finding 2370: kept for the day they are taken back');
  assert.deepEqual(w.events('out', 'FactionUpdate').map((e) => e.body), [{ factionId: 'fighters guild', rank: 2, reputation: 15 }], 'and a page keeps its own word on being thrown out');
  assert.equal(w.events('lead', 'FactionUpdate').length, 0, 'the writer had it from their own dialogue');
  w.quests.handleEvent(lead, 'JournalEntry', entry('A1_4_MuzgobInformant', 25));
  assert.deepEqual(w.players.getCached('mate')?.factions?.blades, { rank: 5 });
  assert.equal(w.events('mate', 'FactionUpdate').length, 2);
  assert.equal(w.journalOf('out').A1_4_MuzgobInformant, 25);
  assert.equal(w.events('out', 'FactionUpdate').length, 1, 'a rank already at the faction\'s last is not raised');
  await w.close();
});

// Finding 621: HH_WinCamonna 110 raises the rank twice, CO_13a 60 ten times.
test('party credit hands on every rank the stage gives, up to the faction\'s last (finding 621)', async () => {
  const tables = buildEffectTables({}, {
    hh_wincamonna: { stages: [50, 110], standing: { 110: { raise: ['hlaalu', 'hlaalu'] } } },
    co_13a: { stages: [50, 60], standing: { 60: { raise: Array(10).fill('east empire company') } } },
  });
  const w = harness({ party: ['lead', 'mate'], rule: 'adjacent', stages: { hh_wincamonna: [50, 110], co_13a: [50, 60] },
    standing: (q, i) => tables.stageStanding?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.players.update('mate', (d) => { d.factions = { hlaalu: { rank: 7 }, 'east empire company': { rank: 1 } }; }, 'now');
  for (const a of ['lead', 'mate']) { w.setJournal(a, 'hh_wincamonna', 50); w.setJournal(a, 'co_13a', 50); }
  w.quests.handleEvent(lead, 'JournalEntry', entry('hh_wincamonna', 110));
  w.quests.handleEvent(lead, 'JournalEntry', entry('co_13a', 60));
  assert.equal(w.players.getCached('mate')?.factions?.['hlaalu']?.rank, 9);
  assert.equal(w.players.getCached('mate')?.factions?.['east empire company']?.rank, 10, 'never past the last rank');
  await w.close();
});

// OT3-1063 (finding 088): A1_1_FindSpymaster 14 is written by Caius's "Report to Caius Cosades"
// with PCJoinFaction "Blades" beside it (A2_1_MeetSulMatuul 45 the same with the Ashlanders). A
// member credited the stage was never a Blade: that line never shows again, so no Blades trainers
// and every later PCRaiseRank skipped them (finding 086's good-standing rule).
test('party credit joins the member to the faction the stage joins (finding 088)', async () => {
  const parsed = parseScript(['Journal, "A1_1_FindSpymaster", 14', 'PCJoinFaction "Blades"', 'modDisposition 10'].join('\n'));
  assert.deepEqual(parsed.standing, [{ quest: 'a1_1_findspymaster', index: 14, rep: [], raise: [], join: ['blades'] }]);
  const tables = buildEffectTables({}, { a1_1_findspymaster: { stages: [10, 14], standing: { 14: { join: ['Blades'] } } } });
  assert.deepEqual(tables.stageStanding?.get('a1_1_findspymaster:14'), { rep: {}, raise: [], join: ['blades'] });
  const w = harness({ party: ['lead', 'mate', 'out', 'old'], rule: 'adjacent', stages: { a1_1_findspymaster: [10, 14] },
    standing: (q, i) => tables.stageStanding?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  for (const a of ['mate', 'out', 'old']) (w.add(a) as { lastInputAt?: number }).lastInputAt = Date.now();
  w.players.update('out', (d) => { d.factions = { blades: { rank: 1, reputation: 3, expelled: true } }; }, 'now');
  w.players.update('old', (d) => { d.factions = { blades: { rank: 4, reputation: 12 } }; }, 'now');
  for (const a of ['lead', 'mate', 'out', 'old']) w.setJournal(a, 'A1_1_FindSpymaster', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('A1_1_FindSpymaster', 14));
  assert.equal(w.journalOf('mate').A1_1_FindSpymaster, 14);
  assert.deepEqual(w.players.getCached('mate')?.factions?.blades, { rank: 1, reputation: 0 });
  assert.deepEqual(unnamed(w.events('mate', 'FactionUpdate')), [{ factionId: 'blades', rank: 1, reputation: 0, add: { q: 'a1_1_findspymaster', i: 14, rank: 0, reputation: 0, join: true, max: 9 } }]);
  assert.equal(w.events('out', 'FactionUpdate').length, 0, 'an expelled member is not rejoined');
  assert.equal(w.players.getCached('out')?.factions?.blades?.expelled, true);
  assert.equal(w.events('old', 'FactionUpdate').length, 0, 'a member keeps their rank');
  assert.deepEqual(w.players.getCached('old')?.factions?.blades, { rank: 4, reputation: 12 });
  await w.close();
});

// OT3-1063 (finding 087): BM_Smugglers 30 is written by Lusius's dialogue with
// "Set LuciusChosen to 1" in the same result; the follow-up lines on "weapons being smuggled"
// filter on it. A member credited the stage without it met a Lusius with nothing to say, and
// TR_Blade 60's BladeFix left the smith's "forge the blade" silent the same way.
test('party credit hands on the story globals the stage sets (finding 087)', async () => {
  const parsed = parseScript(['Journal BM_Smugglers 30', 'Set LuciusChosen to 1', 'set FreedSlavesCounter to FreedSlavesCounter + 1',
    'set Other to ( Other * 2 )', 'if ( GetJournalIndex BM_Smugglers >= 40 )', '\tSet Later to 1', 'endif'].join('\n'));
  assert.deepEqual(parsed.globalSets, [{ quest: 'bm_smugglers', index: 30,
    sets: [['luciuschosen', { v: 1 }], ['freedslavescounter', { add: 1 }], ['other', null]] }], 'only the Journal\'s own block');
  const tables = buildEffectTables({}, {
    bm_smugglers: { stages: [20, 30], globals: { 30: { set: { luciuschosen: 1, pcwerewolf: 1, day: 3 }, add: { freedslavescounter: 1 } } } },
  });
  assert.deepEqual(tables.stageGlobals?.get('bm_smugglers:30'), { set: { luciuschosen: 1, pcwerewolf: 1, day: 3 }, add: { freedslavescounter: 1 } });
  const w = harness({ party: ['lead', 'mate', 'far'], rule: 'adjacent', stages: { bm_smugglers: [20, 30] },
    globals: (q, i) => tables.stageGlobals?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('far', '9,9') as { lastInputAt?: number }).lastInputAt = Date.now();
  for (const a of ['lead', 'mate', 'far']) w.setJournal(a, 'BM_Smugglers', 20);
  w.players.update('mate', (d) => { d.globals = { FreedSlavesCounter: 4 }; }, 'now');
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_Smugglers', 30));
  assert.equal(w.journalOf('mate').BM_Smugglers, 30);
  assert.deepEqual(w.players.getCached('mate')?.globals, { luciuschosen: 1, freedslavescounter: 5 },
    'set and counted from the member\'s own value; never a body or time global');
  assert.deepEqual(w.events('mate', 'GlobalVarUpdate').map((e) => e.body), [{ name: 'luciuschosen', value: 1 }, { name: 'freedslavescounter', value: 5 }]);
  assert.equal(w.events('far', 'GlobalVarUpdate').length, 0, 'a member not credited gets nothing');
  assert.equal(w.players.getCached('far')?.globals, undefined);
  assert.equal(w.events('lead', 'GlobalVarUpdate').length, 0, 'the writer set it in their own dialogue');
  await w.close();
});

// OT3-1063 (finding 465): the Skaal ritual. Each standing stone's script writes two stages at once
// (BM_Water 100 and BM_Stones 60) beside one `set stones to ( stones + 1 )`; the sixth stone makes
// BM_Stones 80. The parenthesised sum was read as "an expression credit cannot repeat", so a friend
// credited BM_Water 100 never counted that stone, their own stone wants BM_Water == 70, and their
// count could never reach 6. The count is one per WRITER: two credited stages of one script are one stone.
test('party credit hands on a counted increment once per writer (finding 465)', async () => {
  const parsed = parseScript('Journal BM_Water 100\nJournal BM_Stones 60\nset stones to ( stones + 1 )\nset a to (a+2)\nset b to ( b + 1 ) * 2');
  assert.deepEqual(parsed.globalSets[0]?.sets, [['stones', { add: 1 }], ['a', { add: 2 }], ['b', null]]);
  const add = { set: {}, add: { stones: 1 } };
  const rows: Record<string, { set: Record<string, number>; add: Record<string, number> }> =
    { 'bm_water:100': add, 'bm_stones:60': add, 'bm_earth:100': add, 'bm_stones:62': add };
  const from: Record<string, string[]> = { 'bm_water:100': ['script:stonewaterscript'], 'bm_stones:60': ['script:stonewaterscript'],
    'bm_earth:100': ['script:stoneearthscript'], 'bm_stones:62': ['script:stoneearthscript'] };
  const w = harness({ party: ['lead', 'mate'], rule: 'any', globals: (q, i) => rows[`${q}:${i}`], writers: (q, i) => from[`${q}:${i}`] });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('mate', 'BM_Water', 70); w.setJournal('mate', 'BM_Earth', 70); w.setJournal('mate', 'BM_Stones', 50);
  const stones = (): number | undefined => w.players.getCached('mate')?.globals?.stones;
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_Water', 100));
  assert.equal(stones(), 1, 'the friend counts the stone');
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_Stones', 60));
  assert.equal(w.journalOf('mate').BM_Stones, 60);
  assert.equal(stones(), 1, 'the same script\'s second stage is the same stone');
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_Earth', 100));
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_Stones', 62));
  assert.equal(stones(), 2, 'another stone counts again');
  await w.close();
});

// OT3-1063 (finding 093): Raven Rock's CO_Choice. Falco's line writes 40 and sets ColonySide 1, Carnius's
// writes 50 and sets it 2; both are finishing stages. A party member who had already sided with Falco
// (40) was moved to 50 ("only forward") with ColonySide 2 when their friend sided with Carnius, and a
// member still at 25 was put on Falco's side by their friend's 40. CO_7's endings all set one value:
// not a choice, still shared by a friend who was there.
test('party credit never makes or flips a choice between endings (finding 093)', async () => {
  const tables = buildEffectTables({}, {
    co_choice: { stages: [22, 25, 40, 50], branches: [40, 50], globals: { 40: { set: { colonyside: 1 } }, 50: { set: { colonyside: 2 } } } },
    co_7: { stages: [70, 80, 90], branches: [80, 90], globals: { 80: { set: { colonystate: 11 } }, 90: { set: { colonystate: 11 } } } },
  });
  assert.deepEqual([...(tables.choiceStages?.get('co_choice') ?? [])].sort(), [40, 50]);
  assert.equal(tables.choiceStages?.has('co_7'), false, 'endings that set one value are not a choice');
  const w = harness({ party: ['lead', 'falco', 'undecided'], rule: 'adjacent',
    stages: { co_choice: [22, 25, 40, 50], co_7: [70, 80, 90] },
    globals: (q, i) => tables.stageGlobals?.get(`${q}:${i}`),
    finishing: (q, i) => tables.questFinishing?.get(q)?.has(i) === true,
    choice: (q, i) => tables.choiceStages?.get(q)?.has(i) === true });
  const lead = w.add('lead');
  for (const a of ['falco', 'undecided']) (w.add(a) as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'CO_Choice', 25); w.setJournal('falco', 'CO_Choice', 40); w.setJournal('undecided', 'CO_Choice', 25);
  w.players.update('falco', (d) => { d.globals = { colonyside: 1 }; }, 'now');
  w.quests.handleEvent(lead, 'JournalEntry', entry('CO_Choice', 50));
  assert.equal(w.journalOf('falco').CO_Choice, 40, 'a member who chose Falco keeps Falco');
  assert.deepEqual(w.players.getCached('falco')?.globals, { colonyside: 1 });
  assert.equal(w.journalOf('undecided').CO_Choice, 25, 'the choice is never made for a member');
  assert.equal(w.events('undecided', 'GlobalVarUpdate').length, 0);
  // Not a choice: a brawl's ending shared by a friend one stage behind, as before; a member already
  // at another ending keeps theirs.
  w.setJournal('lead', 'CO_7', 70); w.setJournal('falco', 'CO_7', 70); w.setJournal('undecided', 'CO_7', 90);
  w.quests.handleEvent(lead, 'JournalEntry', entry('CO_7', 80));
  assert.equal(w.journalOf('falco').CO_7, 80);
  assert.equal(w.journalOf('undecided').CO_7, 90, 'an ending already taken stays');
  await w.close();
});

// OT3-1063 (finding 094): endings and paths picked by a dialogue Choice with no global to tell them apart.
// MV_InnocentAshlanders: Tullius's question "help me?" answers 30 (agreed) or 40 (declined, a finishing
// stage); Tinti's question answers 80 (refused the hides) or 85 (accepted). A friend's decline closed the
// quest for an undecided member, and a member who refused the hides was moved to the friend's 85. And
// BM_WolfGiver 110 is flagged finished but its own ritual script goes on to 120: not two endings, so a
// member at 110 is credited the friend's 120 (093 kept them at 110).
test('party credit never makes a dialogue choice for a member (finding 094)', async () => {
  const info = (id: string, result: string, choice?: number): [string, unknown] => [id, { id, result, conds: choice === undefined ? [] : [{ type: '1', fn: '50', cmp: '0', name: '', value: choice }] }];
  const db = { dials: new Map<string, unknown>([
    ['hides', { id: 'hides', type: 0, infos: new Map([
      info('q1', 'Choice "Yes." 1 "No." 2'), info('a1', 'Journal MV_InnocentAshlanders 30', 1), info('a2', 'Journal MV_InnocentAshlanders 40', 2),
      info('q2', 'Choice "I refuse." 3 "I accept." 4'), info('a3', 'Journal MV_InnocentAshlanders 80', 3), info('a4', 'Journal MV_InnocentAshlanders 85\nAddItem "hides" 1', 4),
      info('q3', 'Choice "Again?" 5 "Later." 6'), info('a5', 'Journal MV_InnocentAshlanders 90', 5), info('a6', 'Journal MV_InnocentAshlanders 90', 5)]) }],
    ['mv_innocentashlanders', { id: 'mv_innocentashlanders', type: 4, infos: new Map() }],
    ['orders', { id: 'orders', type: 0, infos: new Map([['p', { id: 'p', result: 'Journal "A1_V" 55', conds: [{ type: '4', fn: 'JX', cmp: '0', name: 'a1_v', value: 50 }] }]]) }],
  ]) };
  const ash: { branches: number[]; choices?: number[][] } = { branches: [40, 110, 115] };
  const wolf: { branches: number[]; chains?: Record<string, number[]> } = { branches: [110, 120] };
  const promo: { branches: number[]; chains?: Record<string, number[]> } = { branches: [50, 55] };
  const quests = { mv_innocentashlanders: ash, bm_wolfgiver: wolf, a1_v: promo };
  const stages = { 'bm_wolfgiver:110': { effects: [{ op: 'journal', args: ['bm_wolfgiver', '120'] }] } };
  choicesAndChains(db, quests, stages);
  assert.deepEqual(ash.choices, [[30, 40], [80, 85]], 'one group per question; one answer is not a pick');
  assert.deepEqual(wolf.chains, { 110: [120] });
  assert.deepEqual(promo.chains, { 50: [55] }, 'a writer said only at the earlier ending: a chain');
  const tables = buildEffectTables({}, {
    mv_innocentashlanders: { stages: [10, 30, 40, 80, 85, 110, 115], branches: [40, 110, 115], choices: ash.choices },
    bm_wolfgiver: { stages: [100, 105, 110, 120], branches: [110, 120], chains: wolf.chains },
  });
  assert.deepEqual([...(tables.choiceStages?.get('mv_innocentashlanders') ?? [])], [40], 'the declining ending is a choice');
  const w = harness({ party: ['lead', 'undecided', 'refused', 'cured'], rule: 'any',
    stages: { mv_innocentashlanders: [10, 30, 40, 80, 85, 110, 115], bm_wolfgiver: [100, 105, 110, 120] },
    finishing: (q, i) => tables.questFinishing?.get(q)?.has(i) === true,
    choice: (q, i) => tables.choiceStages?.get(q)?.has(i) === true,
    between: (q, a, b) => tables.choiceGroups?.get(q)?.some((g) => g.includes(a) && g.includes(b)) === true,
    continues: (q, a, b) => tables.finishChains?.get(q)?.get(a)?.has(b) === true });
  const lead = w.add('lead');
  for (const a of ['undecided', 'refused', 'cured']) (w.add(a) as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'MV_InnocentAshlanders', 10); w.setJournal('undecided', 'MV_InnocentAshlanders', 10); w.setJournal('refused', 'MV_InnocentAshlanders', 80);
  w.quests.handleEvent(lead, 'JournalEntry', entry('MV_InnocentAshlanders', 40));
  assert.equal(w.journalOf('undecided').MV_InnocentAshlanders, 10, 'a friend declining never closes the quest for a member');
  w.setJournal('lead', 'MV_InnocentAshlanders', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('MV_InnocentAshlanders', 30));
  assert.equal(w.journalOf('undecided').MV_InnocentAshlanders, 30, 'agreeing beside a friend still credits them');
  w.setJournal('lead', 'MV_InnocentAshlanders', 80);
  w.quests.handleEvent(lead, 'JournalEntry', entry('MV_InnocentAshlanders', 85));
  assert.equal(w.journalOf('refused').MV_InnocentAshlanders, 80, 'a member who refused the hides keeps their answer');
  w.setJournal('lead', 'BM_WolfGiver', 110); w.setJournal('cured', 'BM_WolfGiver', 110);
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_WolfGiver', 120));
  assert.equal(w.journalOf('cured').BM_WolfGiver, 120, 'a finished-flagged stage that goes on is not an ending');
  await w.close();
});

// OT3-1063 (finding 095): B8_MeetVivec 50 is written by Vivec's dialogue with
// `player->additem "Wraithguard" 1`. A member credited 50 was past every line that gives it, so
// they could never wear it and never finish the main quest. Party credit hands the stage's items on.
test('party credit hands on the items the stage\'s writer gives (finding 095)', async () => {
  const result = ['Journal "B8_MeetVivec" 50', 'player->additem "Wraithguard" 1', 'player->removeitem "misc_Wraithguard_no_equip" 1',
    'Player->AddItem, "Gold_001", 200', 'AddItem "speaker_thing" 1', 'if ( GetJournalIndex B8_MeetVivec >= 55 )', '\tplayer->additem "later" 1', 'endif'].join('\n');
  assert.deepEqual(parseScript(result).itemGives.filter((g: { items: unknown[] }) => g.items.length > 0),
    [{ quest: 'b8_meetvivec', index: 50, items: [['wraithguard', 1]] }], 'only the player\'s, never gold or the speaker\'s, only the Journal\'s own block');
  const tables = buildEffectTables({}, { b8_meetvivec: { stages: [30, 40, 50, 55], items: { 50: { wraithguard: 1, gold_001: 200 }, 55: { bk_vivecs_plan: 1 } } } });
  assert.deepEqual(tables.stageItems?.get('b8_meetvivec:50'), { wraithguard: 1 }, 'gold is the helper reward\'s, never an item credit');
  const w = harness({ party: ['lead', 'mate', 'behind'], rule: 'adjacent', stages: { b8_meetvivec: [30, 40, 50, 55] },
    items: (q, i) => tables.stageItems?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('behind') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'B8_MeetVivec', 40); w.setJournal('mate', 'B8_MeetVivec', 40); w.setJournal('behind', 'B8_MeetVivec', 30);
  w.quests.handleEvent(lead, 'JournalEntry', entry('B8_MeetVivec', 50));
  assert.equal(w.journalOf('mate').B8_MeetVivec, 50);
  assert.deepEqual(w.given, [['mate', 'wraithguard', 1]], 'the credited member gets Wraithguard; the writer had it from Vivec; a member not credited gets nothing');
  await w.close();
});

// OT3-1063 (finding 096): the 095 credit is once per line and item. Athyn Sarethi's Hortator
// package is ONE dialogue line that writes B5_RedoranHort 50 and B8_MeetVivec 1: two credits, and
// the member got two Hortator rings. And a quest whose journal may move back credited the same
// stage, and its item, again.
test('a stage item is credited once per line, whichever of its stages credits it (finding 096)', async () => {
  const LINE = 'info:redoran hortator:644392992292611115';
  const package_ = { hortatorring: 1, bk_saryoni_note: 1 };
  const w = harness({ party: ['lead', 'mate'], rule: 'any', regress: true,
    stages: { B5_RedoranHort: [40, 50], B8_MeetVivec: [0, 1], HT_Repeat: [10, 20] },
    items: (q, i) => (q === 'b5_redoranhort' && i === 50) || (q === 'b8_meetvivec' && i === 1) ? package_ : q === 'ht_repeat' && i === 20 ? { reward_ring: 1 } : undefined,
    writers: (q, i) => (q === 'b5_redoranhort' && i === 50) || (q === 'b8_meetvivec' && i === 1) ? [LINE] : undefined });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'B5_RedoranHort', 40); w.setJournal('mate', 'B5_RedoranHort', 40);
  w.setJournal('lead', 'B8_MeetVivec', 0); w.setJournal('mate', 'B8_MeetVivec', 0);
  w.quests.handleEvent(lead, 'JournalEntry', entry('B5_RedoranHort', 50));
  w.quests.handleEvent(lead, 'JournalEntry', entry('B8_MeetVivec', 1));
  assert.equal(w.journalOf('mate').B8_MeetVivec, 1, 'both stages are still credited');
  assert.deepEqual(w.given.filter(([, id]) => id === 'hortatorring'), [['mate', 'hortatorring', 1]], 'one ring: the line gives one');
  // A journal that may go back (no writers listed: the stage is the key) is never a second copy.
  w.setJournal('lead', 'HT_Repeat', 10); w.setJournal('mate', 'HT_Repeat', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('HT_Repeat', 20));
  w.setJournal('mate', 'HT_Repeat', 10);
  w.quests.handleEvent(lead, 'JournalEntry', entry('HT_Repeat', 10));
  w.quests.handleEvent(lead, 'JournalEntry', entry('HT_Repeat', 20));
  assert.equal(w.journalOf('mate').HT_Repeat, 20, 'the stage itself is credited again');
  assert.deepEqual(w.given.filter(([, id]) => id === 'reward_ring'), [['mate', 'reward_ring', 1]], 'its item is not');
  await w.close();
});

// OT3-1063 (finding 096): Baladas Demnevanni's reward line for the last Dwemer law book is filtered
// on his own local `givenReward == 0` and sets it to 1. A member credited HT_DwemerLaw 130 got the
// reward (095) but their copy of givenReward stayed 0: handing in their own book played the line
// again, a second reward set. The writer's write of the gating local goes onto the member too,
// whether the result's Set reaches the server before its Journal or after.
test('party credit mirrors the speaker local that gates the item line (finding 096)', async () => {
  const BALADAS = { __refnum: { index: 4242, contentFile: 0 } };
  const setLocal = (name: string, value: number) =>
    new Map<string, unknown>([['ref', BALADAS], ['cellKey', '0,0'], ['name', name], ['value', value]]) as never;
  const tables = buildEffectTables({}, { ht_dwemerlaw: { stages: [10, 130], creditLocals: { 130: ['givenReward', 7] } } });
  assert.deepEqual(tables.stageLocals?.get('ht_dwemerlaw:130'), ['givenreward'], 'phase-quests.json creditLocals, names only');
  const w = harness({ party: ['lead', 'mate', 'late'], rule: 'any', stages: { HT_DwemerLaw: [10, 130], HR_CalderaCorrupt: [10, 30] },
    items: (q, i): Record<string, number> | undefined => q === 'ht_dwemerlaw' && i === 130 ? { 'amulet of admonition': 1 } : q === 'hr_calderacorrupt' && i === 30 ? { key_odral_helvi: 1 } : undefined,
    locals: (q, i) => q === 'ht_dwemerlaw' && i === 130 ? ['givenreward'] : q === 'hr_calderacorrupt' && i === 30 ? ['givenkey'] : undefined });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('late', '30,30') as { lastInputAt?: number }).lastInputAt = Date.now();
  for (const a of ['lead', 'mate', 'late']) { w.setJournal(a, 'HT_DwemerLaw', 10); w.setJournal(a, 'HR_CalderaCorrupt', 10); }
  // Set before Journal (Baladas's result).
  w.quests.handleEvent(lead, 'MemberVarUpdate', setLocal('givenReward', 1));
  w.quests.handleEvent(lead, 'JournalEntry', entry('HT_DwemerLaw', 130));
  const own = (a: string) => w.players.getCached(a)?.memberVars?.['0,0']?.['c:4242:0'];
  assert.equal(own('mate')?.givenReward, 1, 'the credited member\'s own copy of the local is set: the line will not play again for them');
  assert.ok(w.events('mate', 'MemberVarUpdate').some((e) => e.body.name === 'givenReward' && e.body.value === 1), 'and their engine hears it at once');
  // Journal before Set (Cunius's intimidation line: AddItem, Set givenKey, Journal -- or the other way round).
  w.quests.handleEvent(lead, 'JournalEntry', entry('HR_CalderaCorrupt', 30));
  w.quests.handleEvent(lead, 'MemberVarUpdate', setLocal('givenKey', 1));
  assert.equal(own('mate')?.givenKey, 1, 'a Set after the Journal is mirrored too');
  // Only the gating locals, never anything else the speaker's script keeps.
  w.quests.handleEvent(lead, 'MemberVarUpdate', setLocal('companion', 1));
  assert.equal(own('mate')?.companion, undefined, 'a local the table does not name is the writer\'s alone');
  // The credited member far away gets it on their doc (replayed when they load the cell), not live.
  assert.equal(w.journalOf('late').HT_DwemerLaw, 10, 'the far member is not credited (not co-present): nothing mirrored');
  assert.equal(own('late'), undefined);
  await w.close();
});

// OT3-1063 (finding 097): picking up the Moon-and-Star (A2_6_Incarnate 50) starts All_Hortator and
// All_Nerevarine, which write B8_All_Hortator / B8_All_Nerevarine 50 once the Houses and the tribes
// have named the character. A friend beside the picker was credited the stage, the Nerevarine faction
// (088) and its topics (085), but the scripts ran on the picker's engine only: the friend's titles
// were never counted. Party credit starts them on the member's engine and keeps them on the character.
test('party credit starts the quest-driver scripts the stage\'s writer starts (finding 097)', async () => {
  const tables = buildEffectTables({}, { a2_6_incarnate: { stages: [29, 50], scripts: { 50: ['All_Hortator', 'all_nerevarine', 'bad id!'] } } });
  assert.deepEqual(tables.stageScripts?.get('a2_6_incarnate:50'), ['all_hortator', 'all_nerevarine'], 'phase-quests.json scripts, ids only');
  const w = harness({ party: ['lead', 'mate', 'done'], rule: 'any', stages: { A2_6_Incarnate: [29, 50] },
    scripts: (q, i) => tables.stageScripts?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  (w.add('done') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'A2_6_Incarnate', 29); w.setJournal('mate', 'A2_6_Incarnate', 29); w.setJournal('done', 'A2_6_Incarnate', 50);
  w.quests.handleEvent(lead, 'JournalEntry', entry('A2_6_Incarnate', 50));
  assert.deepEqual(w.events('mate', 'ClientScriptStart').map((e) => e.body.script), ['all_hortator', 'all_nerevarine'], 'they start on the member\'s engine');
  assert.deepEqual([...(w.players.getCached('mate')?.scripts ?? [])].sort(), ['all_hortator', 'all_nerevarine'], 'and are kept on the character (a relog starts them again)');
  assert.equal(w.events('done', 'ClientScriptStart').length, 0, 'a member already past the stage (they ran the writer) is not touched');
  assert.equal(w.events('lead', 'ClientScriptStart').length, 0, 'nor the writer');
  await w.close();
});

// OT3-1063 (finding 108): the Sixth House dreams (Sleepers, a global script gated on GetPCSleep:
// A1_Dreams 1/5/10/15, each a one-time MessageBox shown only below its stage). A friend awake beside
// a sleeping member was credited the sleeper's A1_Dreams 5, so their own second dream never came.
test('party credit never hands a sleeper\'s dream to a friend awake beside them (finding 108)', async () => {
  const scripts = new Map([
    ['sleepers', 'begin Sleepers\nif ( GetPCSleep == 0 )\n\treturn\nendif\nJournal A1_Dreams 5\nend'],
    ['commented', '; GetPCSleep is not read here\nJournal A1_Other 10'],
  ]);
  const writers = { 'A1_Dreams:5': ['script:sleepers'], 'A1_Dreams:10': ['script:sleepers', 'info:x:1'], 'A1_Other:10': ['script:commented'] };
  assert.deepEqual(sleepStages(writers, scripts), { a1_dreams: [5] }, 'only a stage every writer of which is a sleep script');
  const tables = buildEffectTables({}, { a1_dreams: { stages: [1, 5, 10, 15], dreams: [1, 5, 15] }, a1_x: { stages: [10, 20] } });
  const w = harness({ party: ['sleeper', 'awake'], rule: 'any', stages: { a1_dreams: [1, 5, 10, 15], a1_x: [10, 20] },
    dream: (q, i) => tables.dreamStages?.get(q)?.has(i) === true });
  const sleeper = w.add('sleeper');
  (w.add('awake') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('sleeper', 'A1_Dreams', 1); w.setJournal('awake', 'A1_Dreams', 1);
  w.quests.handleEvent(sleeper, 'JournalEntry', entry('A1_Dreams', 5));
  assert.equal(w.journalOf('awake').A1_Dreams, 1, 'the friend keeps their own second dream to come');
  assert.ok(w.helped.includes('awake'), 'the helper reward still applies');
  w.setJournal('sleeper', 'A1_X', 10); w.setJournal('awake', 'A1_X', 10);
  w.quests.handleEvent(sleeper, 'JournalEntry', entry('A1_X', 20));
  assert.equal(w.journalOf('awake').A1_X, 20, 'any other stage is still credited');
  await w.close();
});

// OT3-1063 (finding 166): TR_DBAttack 10 ("I was attacked in my sleep") is written by
// db_assassinScript's OnDeath, the local script of the assassins only dbattackScript's PlaceAtPC (a
// GetPCSleep script) puts in the world. Finding 108's rule read only the writer's own text, so a
// partied friend who was awake was told they had been attacked. Commented placements, an assassin
// also placed in a cell, or one spawned by an ordinary script are not the sleeper's own.
test('the sleep ambusher\'s own death stage is the sleeper\'s alone (finding 166)', () => {
  const scripts = new Map([
    ['dbattackscript', 'if ( GetPCSleep == 1 )\n  PlaceAtPC "db_assassin1b" 1 128 1\n  PlaceAtPC, db_assassin2, 1, 128, 1\nendif'],
    ['db_assassinscript', 'if ( GetJournalIndex TR_DBAttack == 0 )\n if ( OnDeath == 1 )\n  Journal TR_DBAttack 10\n endif\nendif'],
    ['dbdartscript', 'if ( player->GetItemCount "ebony dart_db_unique" > 0 )\n Journal TR_DBAttack 20\nendif'],
    ['awakespawn', 'PlaceAtPC "thug" 1 128 1'],
    ['thugscript', 'if ( OnDeath == 1 )\n Journal X_Thug 10\nendif'],
    ['guardscript', 'if ( OnDeath == 1 )\n Journal X_Guard 10\nendif'],
    ['ghostscript', 'if ( OnDeath == 1 )\n Journal X_Ghost 10\nendif'],
    ['commentspawn', 'if ( GetPCSleep == 1 )\n; PlaceAtPC "ghost" 1 128 1\nendif'],
  ]);
  const attached = new Map([
    ['db_assassinscript', ['db_assassin1b', 'db_assassin2']],
    ['dbdartscript', ['ebony dart_db_unique']],
    ['thugscript', ['thug']],
    ['guardscript', ['db_assassin1b', 'cell guard']],
    ['ghostscript', ['ghost']],
  ]);
  const placed = new Map([['c:1:0', { id: 'cell guard', cell: 'x' }]]);
  const writers = {
    'TR_DBAttack:10': ['script:db_assassinscript'],
    'TR_DBAttack:20': ['script:db_assassinscript', 'script:dbdartscript'],
    'X_Thug:10': ['script:thugscript'],
    'X_Guard:10': ['script:guardscript'],
    'X_Ghost:10': ['script:ghostscript'],
  };
  assert.deepEqual(sleepStages(writers, scripts, attached, placed), { tr_dbattack: [10] },
    'the ambusher\'s OnDeath stage only; the dart pick-up, an awake spawn, a cell-placed actor and a commented placement are not');
  assert.deepEqual(sleepStages(writers, scripts), {}, 'without the attachments nothing changes (the old call)');
});

// OT3-1063 (finding 167): TR_DBAttack 20 ("the dart") is written live only by db_assassinScript (the
// sleeper's private ambusher, after its own OnDeath wrote 10). dbdartScript, its twin, is attached to
// nothing and started by nothing, yet its presence as a writer kept 20 party-credited: an awake friend
// was told they had found the dart. A dead writer is ignored only when a live one remains, and a live
// non-sleep writer still keeps the stage shared.
test('a writer nothing runs does not make the sleeper\'s dart stage everyone\'s (finding 167)', () => {
  const scripts = new Map([
    ['dbattackscript', 'if ( GetPCSleep == 1 )\n  PlaceAtPC "db_assassin1b" 1 128 1\nendif'],
    ['db_assassinscript', 'if ( OnDeath == 1 )\n Journal TR_DBAttack 10\nendif\nif ( player->GetItemCount "ebony dart_db_unique" > 0 )\n Journal TR_DBAttack 20\nendif'],
    ['dbdartscript', 'if ( player->GetItemCount "ebony dart_db_unique" > 0 )\n Journal TR_DBAttack 20\nendif'],
    ['awakescript', 'Journal X_Live 10'],
  ]);
  const attached = new Map([['db_assassinscript', ['db_assassin1b']], ['awakescript', ['some ring']]]);
  const e = (o: Partial<{ classes: string[]; startedBy: string[]; attachedTo: string[] }>) => ({ classes: [], startedBy: [], stoppedBy: [], attachedTo: [], ...o });
  const classes = {
    dbattackscript: e({ classes: ['global'], startedBy: ['script:marktrstartscript'] }),
    db_assassinscript: e({ classes: ['local'], attachedTo: ['db_assassin1b'] }),
    dbdartscript: e({}),
    awakescript: e({ classes: ['local'], attachedTo: ['some ring'] }),
  };
  const writers = {
    'TR_DBAttack:10': ['script:db_assassinscript'],
    'TR_DBAttack:20': ['script:db_assassinscript', 'script:dbdartscript'],
    'X_Dead:10': ['script:dbdartscript'],
    'X_Live:10': ['script:db_assassinscript', 'script:awakescript'],
  };
  assert.deepEqual(sleepStages(writers, scripts, attached, new Map(), classes), { tr_dbattack: [10, 20] },
    'the dead twin is ignored; a stage with only dead writers or a live awake writer is not the sleeper\'s');
  assert.deepEqual(sleepStages(writers, scripts, attached, new Map()), { tr_dbattack: [10] }, 'without the classes, the old answer');
});

// OT3-1063 (finding 109): Divayth Fyr's potion (the "potion" result, Choice 5) writes A2_3_CorprusCure 50
// beside `player->removespell corprus` and the three immunities. His potion topic says "It worked" to
// anyone at 50, so a member credited the stage by a friend's drink kept Corprus for good.
test('party credit hands on the spells the stage\'s line gives and takes (finding 109)', async () => {
  const result = 'Journal "A2_3_CorprusCure" 50\nplayer->addspell "common disease immunity"\nplayer->addspell "corprus immunity"\nCast "Cure Blight Disease" Player\nplayer->removespell corprus';
  const g = parseScript(result).spellGives.filter((x: { add: string[]; remove: string[] }) => x.add.length + x.remove.length > 0);
  assert.deepEqual(g, [{ quest: 'a2_3_corpruscure', index: 50, add: ['common disease immunity', 'corprus immunity'], remove: ['corprus'] }]);
  const tables = buildEffectTables({}, { A2_3_CorprusCure: { stages: [25, 40, 46, 50], spells: { 50: { add: ['common disease immunity', 'corprus immunity'], remove: ['Corprus'] } } } });
  assert.deepEqual(tables.stageSpells?.get('a2_3_corpruscure:50'), { add: ['common disease immunity', 'corprus immunity'], remove: ['corprus'] });
  const w = harness({ party: ['drinker', 'friend'], rule: 'any', stages: { a2_3_corpruscure: [25, 40, 46, 50] },
    spells: (q, i) => tables.stageSpells?.get(`${q}:${i}`) });
  const drinker = w.add('drinker');
  (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('drinker', 'A2_3_CorprusCure', 46); w.setJournal('friend', 'A2_3_CorprusCure', 46);
  w.quests.handleEvent(drinker, 'JournalEntry', entry('A2_3_CorprusCure', 50));
  assert.equal(w.journalOf('friend').A2_3_CorprusCure, 50, 'the stage is credited');
  const cure = [['common disease immunity', 'corprus immunity'], ['corprus']];
  assert.deepEqual(w.spelled, [['drinker', ...cure], ['friend', ...cure]], 'and the cure with it: on the drinker\'s record (finding 1261) and to the member');
  await w.close();
});

// OT3-1063 (finding 110): Bloodmoon's cure scroll (Lycanthropycure: `if ( PCWerewolf != 1 ) return`,
// then Journal BM_Lycanthropycure 20 and the cure). Two werewolf friends: the one who read it was
// cured; the other was credited 20, so their own scroll (which runs only below 20) never cured them.
// Molag Bal's cure (vampireMolag: `if ( PCVampire != 0 )` around MS_VampireCure 50) the same. A race
// test is not body state: DA_Malacath 10 is written for Orcs and others alike.
test('party credit never hands a friend a stage written only behind the writer\'s own vampirism or lycanthropy (finding 110)', async () => {
  const scripts = new Map([
    ['lycanthropycure', 'begin Lycanthropycure\nif ( onground == 1 )\n\treturn\nendif\nif ( PCWerewolf != 1 )\n\treturn\nendif\nif ( GetJournalIndex BM_Lycanthropycure < 20 )\n\tif ( onactivate == 1 )\n\t\tJournal "BM_Lycanthropycure" 20\n\tendif\nendif\nend'],
    ['vampiremolag', 'begin VampireMolag\nif ( talk == 1 )\n\tif ( GetJournalIndex "MS_VampireCure" == 40 )\n\t\tif ( PCVampire != 0 )\n\t\t\tJournal "MS_VampireCure" 50\n\t\tendif\n\tendif\nendif\nend'],
    ['malacath', 'begin malacath\nif ( GetRace "Orc" == 1 )\n\tJournal DA_Malacath 10\nelse\n\tJournal DA_Malacath 10\nendif\nend'],
    ['human', 'begin human\nif ( PCVampire == 0 )\n\tJournal MS_X 10\nendif\nif ( PCVampire == 1 )\n\treturn\nendif\nJournal MS_X 20\nif ( PCVampire == 0 )\n\tJournal MS_X 30\nelse\n\tJournal MS_X 40\nendif\nend'],
    ['mixed', 'begin mixed\nif ( PCWerewolf == 1 )\n\tJournal MS_Y 10\nendif\nJournal MS_Y 10\nend'],
  ]);
  const infos = new Map([
    ['info:been infected:1', { result: 'Journal BM_SkaalAttack 95', conds: [{ type: '2', fn: 'sX', cmp: '0', name: 'pcwerewolf', value: 1 }] }],
    ['info:been infected:2', { result: 'Journal BM_SkaalAttack 100', conds: [{ type: '2', fn: 'sX', cmp: '1', name: 'pcwerewolf', value: 1 }] }],
    ['info:clan:1', { result: 'Journal VA_VampChild 20', conds: [{ type: '1', fn: '60', cmp: '0', name: '', value: 1 }] }],
  ]);
  const writers = { 'BM_Lycanthropycure:20': ['script:lycanthropycure'], 'MS_VampireCure:50': ['script:vampiremolag'],
    'DA_Malacath:10': ['script:malacath'], 'MS_X:10': ['script:human'], 'MS_X:20': ['script:human'], 'MS_X:30': ['script:human'],
    'MS_X:40': ['script:human'], 'MS_Y:10': ['script:mixed'], 'BM_SkaalAttack:95': ['info:been infected:1'],
    'BM_SkaalAttack:100': ['info:been infected:2'], 'VA_VampChild:20': ['info:clan:1'], 'MS_VampireCure:30': ['script:vampiremolag', 'info:been infected:2'] };
  assert.deepEqual(bodyStateStages(writers, scripts, (k: string) => infos.get(k)),
    { bm_lycanthropycure: [20], ms_vampirecure: [50], ms_x: [40], bm_skaalattack: [95], va_vampchild: [20] },
    'only stages every write of which is behind a body-state gate; race tests and the ordinary state do not count');
  const tables = buildEffectTables({}, { bm_lycanthropycure: { stages: [10, 20, 30], body: [20] }, da_malacath: { stages: [10, 20] } });
  const w = harness({ party: ['cured', 'wolf'], rule: 'any', stages: { bm_lycanthropycure: [10, 20, 30], da_malacath: [10, 20] },
    body: (q, i) => tables.bodyStages?.get(q)?.has(i) === true });
  const cured = w.add('cured');
  (w.add('wolf') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('cured', 'BM_Lycanthropycure', 10); w.setJournal('wolf', 'BM_Lycanthropycure', 10);
  w.quests.handleEvent(cured, 'JournalEntry', entry('BM_Lycanthropycure', 20));
  assert.equal(w.journalOf('wolf').BM_Lycanthropycure, 10, 'the friend keeps their own cure to come');
  assert.ok(w.helped.includes('wolf'), 'the helper reward still applies');
  w.setJournal('cured', 'DA_Malacath', 10); w.setJournal('wolf', 'DA_Malacath', 10);
  w.quests.handleEvent(cured, 'JournalEntry', entry('DA_Malacath', 20));
  assert.equal(w.journalOf('wolf').DA_Malacath, 20, 'any other stage is still credited');
  await w.close();
});

// OT3-1063 (finding 111): Almalexia's "must be stopped" writes TR_SothaSil 20 and starts SothaSilTeleport
// (Player->PositionCell into the Clockwork City); her offer is filtered on TR_SothaSil == 10. A friend
// credited 20 stayed in Mournhold and could never be sent. The same for a script that moves the player
// itself (the Mortrag gate). A stage only some of whose writers move the writer is still credited.
test('party credit leaves a stage whose line moves the writer elsewhere to the friend (finding 111)', async () => {
  const scripts = new Map([
    ['sothasilteleport', 'begin SothaSilTeleport\nPlayer->PositionCell -50, -124, -37, 90, "Sotha Sil, Outer Flooded Halls"\n;Journal TR_SothaSil 20\nstopscript SothaSilTeleport\nend'],
    ['gate', 'begin gate\nif ( OnActivate == 1 )\n\tPlayer->PositionCell 1 2 3 0 "Solstheim, Mortrag Glacier"\nendif\nJournal BM_WildHunt 100\nend'],
    ['npcmove', 'begin npcmove\n"Llaals Ores"->PositionCell 1 2 3 0 "Tel Aruhn"\nJournal HH_X 10\nend'],
    ['commented', 'begin commented\n;Player->PositionCell 1 2 3 0 "X"\nJournal MS_Z 10\nend'],
  ]);
  const infos = new Map([
    ['info:must be stopped:1', { result: 'Journal TR_SothaSil 20\r\nStartScript SothaSilTeleport\r\nGoodbye' }],
    ['info:must be stopped:2', { result: 'Journal TR_SothaSil 10\r\nChoice "I am prepared to go." 1' }],
    ['info:other:1', { result: 'Journal MS_W 10' }],
  ]);
  const writers = { 'TR_SothaSil:20': ['info:must be stopped:1'], 'TR_SothaSil:10': ['info:must be stopped:2'],
    'BM_WildHunt:100': ['script:gate'], 'HH_X:10': ['script:npcmove'], 'MS_Z:10': ['script:commented'],
    'MS_W:10': ['info:other:1', 'script:gate'] };
  assert.deepEqual(teleportStages(writers, scripts, (k: string) => infos.get(k)), { tr_sothasil: [20], bm_wildhunt: [100] },
    'only stages every writer of which moves the player (directly or by StartScript); an NPC moved or a comment does not count');
  const tables = buildEffectTables({}, { tr_sothasil: { stages: [10, 20, 50], journey: [20] } });
  const w = harness({ party: ['nerevarine', 'friend'], rule: 'any', stages: { tr_sothasil: [10, 20, 50] },
    journey: (q, i) => tables.journeyStages?.get(q)?.has(i) === true });
  const writer = w.add('nerevarine');
  (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('nerevarine', 'TR_SothaSil', 10); w.setJournal('friend', 'TR_SothaSil', 10);
  w.quests.handleEvent(writer, 'JournalEntry', entry('TR_SothaSil', 20));
  assert.equal(w.journalOf('friend').TR_SothaSil, 10, 'the friend can still ask Almalexia to send them');
  assert.ok(w.helped.includes('friend'), 'the helper reward still applies');
  await w.close();
});

// OT3-1063 (finding 503): what 471 left. A writer who never had the quest (Dagoth Fovon killed before anybody asked
// for it: TT_Hassour 100 at once) proves nothing about the stages between, so the stage list decides, and it holds
// stages nothing in the game writes (TT_Hassour 50). A friend one real stage behind was told to catch up on one.
test("party credit 'adjacent' does not count a stage nothing can write as skipped (finding 503)", async () => {
  const tables = buildEffectTables({}, { tt_hassour: { stages: [10, 50, 100], unwritten: [50] }, il_x: { stages: [10, 30, 40, 50], unwritten: [30] } });
  const w = harness({ party: ['pilgrim', 'friend'], rule: 'adjacent', stages: { tt_hassour: [10, 50, 100], il_x: [10, 30, 40, 50] },
    unwritten: (q, i) => tables.unwrittenStages?.get(q)?.has(i) === true });
  const writer = w.add('pilgrim');
  (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('friend', 'TT_Hassour', 10); w.setJournal('friend', 'IL_X', 10);
  w.quests.handleEvent(writer, 'JournalEntry', entry('TT_Hassour', 100));
  assert.equal(w.journalOf('friend').TT_Hassour, 100, 'nobody can be at 50: the friend skipped nothing');
  w.quests.handleEvent(writer, 'JournalEntry', entry('IL_X', 50));
  assert.equal(w.journalOf('friend').IL_X, 10, 'a stage that is really played (40) is still not skipped');
  await w.close();
});

// OT3-1063 (finding 504): Lalatia Varian gives Foe-Grinder or Foe-Quern by the speaker's Blunt Weapon skill, Chaplain
// Ogrul the spell they ask for. The credited friend got neither, and their journal was past the line for good.
test('party credit leaves a stage whose reward is picked to the friend (finding 504)', async () => {
  const tables = buildEffectTables({}, { ic29_crusher: { stages: [15, 50], pick: [50] }, ic2_muck: { stages: [10, 15, 50], pick: [15] } });
  for (const rule of ['adjacent', 'any'] as const) {
    const w = harness({ party: ['pilgrim', 'friend'], rule, stages: { ic29_crusher: [15, 50], ic2_muck: [10, 15, 50] },
      pick: (q, i) => tables.pickStages?.get(q)?.has(i) === true });
    const writer = w.add('pilgrim');
    (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
    for (const who of ['pilgrim', 'friend']) { w.setJournal(who, 'IC29_Crusher', 15); w.setJournal(who, 'IC2_Muck', 10); }
    w.quests.handleEvent(writer, 'JournalEntry', entry('IC29_Crusher', 50));
    assert.equal(w.journalOf('friend').IC29_Crusher, 15, `${rule}: they still hand in their own and get the hammer for their skill`);
    w.quests.handleEvent(writer, 'JournalEntry', entry('IC2_Muck', 15));
    w.quests.handleEvent(writer, 'JournalEntry', entry('IC2_Muck', 50));
    assert.equal(w.journalOf('friend').IC2_Muck, 10, `${rule}: nor are they moved past the pick by the stage after it`);
    w.setJournal('pilgrim', 'IC2_Muck', 10);
    w.quests.handleEvent(writer, 'JournalEntry', entry('IC2_Muck', 50));
    assert.equal(w.journalOf('friend').IC2_Muck, 10, `${rule}: also when the writer passed it by from where they both stood (471)`);
    await w.close();
  }
});

// OT3-1063 (finding 505): two friends are sent to cure Lette. In one's world she dies, and they report it: TT_CuringTouch
// 200. The other stood where they stood (471) and was credited the failure, with their own Lette alive to be cured.
test('party credit never hands a friend the ending that hinges on a death in the writer\'s world (finding 505)', async () => {
  const tables = buildEffectTables({}, { tt_curingtouch: { stages: [10, 100, 200], branches: [100, 200], byDeath: [200] } });
  for (const rule of ['adjacent', 'any'] as const) {
    const w = harness({ party: ['healer', 'friend'], rule, stages: { tt_curingtouch: [10, 100, 200] },
      finishing: (q, i) => tables.questFinishing?.get(q)?.has(i) === true, choice: (q, i) => tables.choiceStages?.get(q)?.has(i) === true });
    const writer = w.add('healer');
    (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
    for (const who of ['healer', 'friend']) w.setJournal(who, 'TT_CuringTouch', 10);
    w.quests.handleEvent(writer, 'JournalEntry', entry('TT_CuringTouch', 200));
    assert.equal(w.journalOf('friend').TT_CuringTouch, 10, `${rule}: their own Lette lives`);
    w.setJournal('healer', 'TT_CuringTouch', 10);
    w.quests.handleEvent(writer, 'JournalEntry', entry('TT_CuringTouch', 100));
    assert.equal(w.journalOf('friend').TT_CuringTouch, 100, `${rule}: the cure is still shared`);
    await w.close();
  }
});

// OT3-1063: docs/sp-with-friends/party-credit-rules.md is what people read instead of creditParty. Its refusal table
// names each refusal by its log line, in the order the code asks.
const RULES = fileURLToPath(new URL('../../docs/sp-with-friends/party-credit-rules.md', import.meta.url));
test("the rules table names every refusal in the code's order", { skip: existsSync(RULES) ? false : 'no docs (a server/ copy)' }, () => {
  const src = readFileSync(fileURLToPath(new URL('../src/core/quests.ts', import.meta.url)), 'utf8');
  const from = src.indexOf('private creditParty(');
  const body = src.slice(from, src.indexOf('const topics = this.ctx.stageTopics', from));
  const code = [...body.matchAll(/'quest\.party_credit_(\w+)'/g)].map((m) => m[1]!);
  const doc = [...readFileSync(RULES, 'utf8').matchAll(/^\| \d+[a-z]? \|[^|]*\| `(\w+)` \|/gm)].map((m) => m[1]!).filter((r, i, all) => r !== all[i - 1]);
  assert.ok(code.length >= 9, `only ${code.length} refusals found in creditParty`);
  assert.deepEqual(doc, code);
});

// OT3-1063 (finding 112): the consolidation audit of creditParty. The skips (dream 108, body 110,
// journey 111, ending choice 093) refused the stage itself, but under 'any' the NEXT write jumped
// a friend straight past it: Almalexia's send (TR_SothaSil 20) was kept for the friend, then the
// writer's 50 in the Clockwork City put the friend's journal at 50 while they stood in Mournhold.
test("party credit 'any' never jumps a friend past a stage the skips keep theirs (finding 112)", async () => {
  const tables = buildEffectTables({}, { tr_sothasil: { stages: [10, 20, 50, 70], journey: [20] },
    a1_dreams: { stages: [1, 5, 10], dreams: [5] }, mt_writsaren: { stages: [10, 80, 90, 100], alternatives: [[80, 90]] } });
  const opts = { party: ['nerevarine', 'friend'], rule: 'any' as const,
    stages: { tr_sothasil: [10, 20, 50, 70], a1_dreams: [1, 5, 10], mt_writsaren: [10, 80, 90, 100] },
    journey: (q: string, i: number) => tables.journeyStages?.get(q)?.has(i) === true,
    dream: (q: string, i: number) => tables.dreamStages?.get(q)?.has(i) === true,
    alt: (q: string, x: number, y: number) => tables.stageAlternatives.get(q)?.has(`${x}:${y}`) === true };
  const w = harness(opts);
  const writer = w.add('nerevarine');
  (w.add('friend') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('nerevarine', 'TR_SothaSil', 10); w.setJournal('friend', 'TR_SothaSil', 10);
  w.quests.handleEvent(writer, 'JournalEntry', entry('TR_SothaSil', 20));
  w.quests.handleEvent(writer, 'JournalEntry', entry('TR_SothaSil', 50));
  assert.equal(w.journalOf('friend').TR_SothaSil, 10, 'not moved past the trip they still have to take');
  assert.equal(w.events('friend', 'ChatMessage').length, 0, 'no chat line: the HUD stays vanilla');
  // Once the friend takes the trip themselves, credit picks up again.
  w.setJournal('friend', 'TR_SothaSil', 20);
  w.quests.handleEvent(writer, 'JournalEntry', entry('TR_SothaSil', 70));
  assert.equal(w.journalOf('friend').TR_SothaSil, 70, 'past their own trip: credited as before');
  // A dream is never jumped either; an ordinary stage in between still is under 'any'.
  w.setJournal('nerevarine', 'A1_Dreams', 1); w.setJournal('friend', 'A1_Dreams', 1);
  w.quests.handleEvent(writer, 'JournalEntry', entry('A1_Dreams', 10));
  assert.equal(w.journalOf('friend').A1_Dreams, 1, 'their own dream (5) still comes');
  w.setJournal('nerevarine', 'MT_WritSaren', 10); w.setJournal('friend', 'MT_WritSaren', 10);
  w.quests.handleEvent(writer, 'JournalEntry', entry('MT_WritSaren', 100));
  assert.equal(w.journalOf('friend').MT_WritSaren, 100, "'any' still copies over an ordinary stage");
  await w.close();
});

// OT3-1063 (finding 395): finding 394's credit mirrored any same-named local the writer set within
// 5 s. `state` is a common local: A setting another object's `state` beside Sotha Sil's body leaked
// that object's value onto B. A table entry `state@<refKey>` names the clicked ref: only its write goes.
test('a ref-qualified credit local mirrors only that ref\'s write (finding 395)', async () => {
  const at = (index: number, name: string, value: number) =>
    new Map<string, unknown>([['ref', { __refnum: { index, contentFile: 0 } }], ['cellKey', '0,0'], ['name', name], ['value', value]]) as never;
  const tables = buildEffectTables({}, { tr_sothasil: { stages: [20, 50], creditLocals: { 50: ['state@c:4242:0'] } } });
  assert.deepEqual(tables.stageLocals?.get('tr_sothasil:50'), ['state@c:4242:0']);
  const w = harness({ party: ['lead', 'mate'], rule: 'any', stages: { TR_SothaSil: [20, 50] }, locals: (q, i) => tables.stageLocals?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('mate') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.setJournal('lead', 'TR_SothaSil', 20); w.setJournal('mate', 'TR_SothaSil', 20);
  w.quests.handleEvent(lead, 'MemberVarUpdate', at(9999, 'state', 3)); // another object's state, before
  w.quests.handleEvent(lead, 'MemberVarUpdate', at(4242, 'state', 1)); // the body
  w.quests.handleEvent(lead, 'JournalEntry', entry('TR_SothaSil', 50));
  w.quests.handleEvent(lead, 'MemberVarUpdate', at(8888, 'state', 2)); // another object's state, after
  const vars = w.players.getCached('mate')?.memberVars?.['0,0'] ?? {};
  assert.equal(vars['c:4242:0']?.state, 1, 'the body\'s state goes onto the friend');
  assert.equal(vars['c:9999:0']?.state, undefined, 'another object\'s state before the stage stays the writer\'s');
  assert.equal(vars['c:8888:0']?.state, undefined, 'and after it too');
  await w.close();
});

// Finding 885: Sotha Sil's body opens a message box before it sets its `state`, and a client files no local while a box
// waits for its answer (finding 172). The journal line goes out at once, so the credit waited 5 s for a write that comes
// when the writer has read the box. A local named with its object can wait: nothing else writes it.
test('a credited object local waits for the writer to answer the message box (finding 885)', async () => {
  let now = 1_800_000_000_000;
  const real = Date.now; Date.now = () => now;
  try {
    const at = (index: number, name: string, value: number) =>
      new Map<string, unknown>([['ref', { __refnum: { index, contentFile: 0 } }], ['cellKey', '0,0'], ['name', name], ['value', value]]) as never;
    const tables = buildEffectTables({}, { tr_sothasil: { stages: [20, 50], creditLocals: { 50: ['state@c:4242:0', 'givenreward'] } } });
    const w = harness({ party: ['lead', 'mate'], rule: 'any', stages: { TR_SothaSil: [20, 50] }, locals: (q, i) => tables.stageLocals?.get(`${q}:${i}`) });
    const lead = w.add('lead');
    (w.add('mate') as { lastInputAt?: number }).lastInputAt = now;
    w.setJournal('lead', 'TR_SothaSil', 20); w.setJournal('mate', 'TR_SothaSil', 20);
    const mate = (ref: string, name: string): number | undefined => w.players.getCached('mate')?.memberVars?.['0,0']?.[ref]?.[name];
    w.quests.handleEvent(lead, 'JournalEntry', entry('TR_SothaSil', 50));
    now += 40_000; // the box is read, and closed
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(9999, 'state', 3));
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(7777, 'givenreward', 1));
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(4242, 'state', 1));
    assert.equal(mate('c:4242:0', 'state'), 1, 'the body\'s state, 40 s after the journal line');
    assert.equal(mate('c:9999:0', 'state'), undefined, 'another object\'s stays the writer\'s');
    assert.equal(mate('c:7777:0', 'givenreward'), undefined, 'a bare name still has its 5 s only: any object could have it');
    now += 20_000;
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(4242, 'state', 2));
    assert.equal(mate('c:4242:0', 'state'), 1, 'handed on: what the writer does with the object later is their own');
    await w.close();
  } finally { Date.now = real; }
});

test('a credited object local that came with the stage is not waited for (finding 885)', async () => {
  let now = 1_800_000_000_000;
  const real = Date.now; Date.now = () => now;
  try {
    const at = (value: number) => new Map<string, unknown>([['ref', { __refnum: { index: 4242, contentFile: 0 } }], ['cellKey', '0,0'], ['name', 'state'], ['value', value]]) as never;
    const w = harness({ party: ['lead', 'mate'], rule: 'any', stages: { TR_SothaSil: [20, 50] }, locals: (q, i) => (`${q}:${i}` === 'tr_sothasil:50' ? ['state@c:4242:0'] : undefined) });
    const lead = w.add('lead');
    (w.add('mate') as { lastInputAt?: number }).lastInputAt = now;
    w.setJournal('lead', 'TR_SothaSil', 20); w.setJournal('mate', 'TR_SothaSil', 20);
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(1));
    w.quests.handleEvent(lead, 'JournalEntry', entry('TR_SothaSil', 50));
    now += 20_000;
    w.quests.handleEvent(lead, 'MemberVarUpdate', at(2));
    assert.equal(w.players.getCached('mate')?.memberVars?.['0,0']?.['c:4242:0']?.state, 1);
    await w.close();
  } finally { Date.now = real; }
});

// Finding 1270: the box may stay open for minutes, and the friend's page may close in them (or the writer's own: they
// come back and click again). The wait looked for the friend among those in the world, and was kept under the writer's
// connection: the value was dropped, and the friend's own copy never learned what the credited stage had already done.
test('a credited object local reaches a friend whose page closed while the writer read the message box (finding 1270)', async () => {
  let now = 1_800_000_000_000;
  const real = Date.now; Date.now = () => now;
  try {
    const at = (index: number, name: string, value: number) =>
      new Map<string, unknown>([['ref', { __refnum: { index, contentFile: 0 } }], ['cellKey', '0,0'], ['name', name], ['value', value]]) as never;
    const play = async (between: (w: ReturnType<typeof harness>, lead: Player, mate: Player) => void): Promise<Sent[]> => {
      const w = harness({ party: ['lead', 'mate'], rule: 'any', stages: { TR_SothaSil: [20, 50] }, locals: (q, i) => (`${q}:${i}` === 'tr_sothasil:50' ? ['state@c:4242:0'] : undefined) });
      const lead = w.add('lead'), mate = w.add('mate');
      (mate as { lastInputAt?: number }).lastInputAt = now;
      w.setJournal('lead', 'TR_SothaSil', 20); w.setJournal('mate', 'TR_SothaSil', 20);
      w.quests.handleEvent(lead, 'JournalEntry', entry('TR_SothaSil', 50));
      between(w, lead, mate);
      now += 40_000;
      w.quests.handleEvent(lead, 'MemberVarUpdate', at(9999, 'state', 3));
      w.quests.handleEvent(lead, 'MemberVarUpdate', at(4242, 'state', 1));
      const vars = w.players.getCached('mate')?.memberVars?.['0,0'];
      assert.equal(vars?.['c:4242:0']?.state, 1, 'on their character, for the next time the cell loads');
      assert.equal(vars?.['c:9999:0'], undefined, 'and nothing else');
      const told = w.events('mate', 'MemberVarUpdate');
      await w.close();
      return told;
    };
    assert.equal((await play((_w, _lead, mate) => { (mate as { inWorld: boolean }).inWorld = false; })).length, 0, 'nobody is there to be told');
    assert.equal((await play((_w, lead) => { (lead as { id: number }).id = 77; })).length, 1, 'the writer came back on a new connection');
  } finally { Date.now = real; }
});

// Finding 1560: party credit asked who was in the world in the second of the write. A friend beside the leader whose page was
// loading again just then got nothing, and by the rule 'adjacent' nothing of that quest any more, step after step.
test('a friend whose page reloads while the leader takes a step has it when they are back (finding 1560)', async () => {
  let now = 1_800_000_000_000;
  const real = Date.now; Date.now = () => now;
  try {
    type M = Player & { inWorld: boolean; lastInputAt?: number; charId: string };
    const play = async (o: { mateAt?: string; idle?: number; awayMs?: number; early?: boolean; leadGone?: boolean; twice?: boolean; landing?: boolean; own?: number; other?: boolean }) => {
      const w = harness({ party: ['lead', 'mate'], rule: 'adjacent', stages: { mq: [10, 20, 30, 40], other: [10, 20] }, items: (_q, i) => (i === 20 ? { ring_test_a: 1 } : undefined) });
      const lead = w.add('lead') as M, mate = w.add('mate', o.mateAt ?? '0,0') as M;
      mate.lastInputAt = now - (o.idle ?? 1000);
      w.setJournal('lead', 'mq', 10); w.setJournal('mate', 'mq', 10); w.setJournal('lead', 'other', 10); w.setJournal('mate', 'other', 10);
      const leave = () => { mate.inWorld = false; w.quests.onCharacterLeft(mate); };
      const back = () => { mate.inWorld = true; w.quests.onCharacterBack(mate); };
      leave();
      now += 5_000;
      w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 20));
      now += 60_000;
      w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 30));
      assert.equal(w.journalOf('mate').mq, 10, 'not before they are back');
      if (o.twice) { back(); leave(); } // gone again before the first seconds are over
      if (o.landing) { // back, the page has said no cell and no key was pressed yet
        const at = mate.cellKey!; delete (mate as { cellKey?: string }).cellKey; delete mate.lastInputAt; back();
        w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 40));
        assert.equal(w.journalOf('mate').mq, 10);
        mate.cellKey = at;
        w.quests.creditMissed(mate);
        w.quests.handleEvent(lead, 'JournalEntry', entry('other', 20));
      }
      now += o.awayMs ?? 30_000;
      if (o.leadGone) lead.inWorld = false;
      if (o.other) mate.charId = 'mate2';
      mate.lastInputAt = now;
      back();
      if (o.own !== undefined) w.setJournal('mate', 'mq', o.own); // taken alone meanwhile
      if (o.early) w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 40)); // the leader goes on at once
      w.quests.creditMissed(mate);
      const told = w.events('mate', 'JournalEntry').map((e) => e.body['index']);
      w.quests.creditMissed(mate);
      assert.equal(w.events('mate', 'JournalEntry').length, told.length, 'once');
      const out = { at: w.journalOf('mate').mq, told, given: w.given.length, second: w.journalOf('mate2').mq };
      await w.close();
      return out;
    };
    assert.deepEqual(await play({}), { at: 30, told: [20, 30], given: 1, second: undefined }, 'both steps, in order, with what the line hands over');
    assert.equal((await play({ awayMs: 120_000 })).at, 30, 'a page that takes minutes');
    assert.equal((await play({ awayMs: 20 * 60_000 })).at, 30, 'a machine that had to be started again');
    assert.deepEqual((await play({ early: true })).told, [20, 30, 40], 'before the next one is judged');
    assert.equal((await play({ twice: true })).at, 30, 'a second reload in between');
    assert.deepEqual((await play({ landing: true })).told, [20, 30, 40, 20], 'while they are landing, and before their first key');
    assert.equal((await play({ leadGone: true })).at, 30, 'the leader has gone to bed');
    assert.deepEqual(await play({ own: 40 }), { at: 40, told: [], given: 0, second: undefined }, 'who took them alone meanwhile is not moved back and given nothing twice');
    assert.deepEqual((await play({ own: 20 })).told, [30], 'or only the one they lack');
    assert.equal((await play({ mateAt: '9,9' })).at, 10, 'somebody who was elsewhere missed nothing');
    assert.equal((await play({ idle: 6 * 60_000 })).at, 10, 'nor somebody who had walked away from the keyboard');
    assert.equal((await play({ awayMs: 40 * 60_000 })).at, 10, 'nor who stayed away');
    assert.deepEqual(await play({ other: true }), { at: 10, told: [], given: 0, second: undefined }, "nor the account's other character");
  } finally { Date.now = real; }
});

// Finding 1562: the same after a restart of the server, which has seen nobody leave: by the file of the one before.
test('a server that has just started knows by the file of the last one whom to keep a step for (finding 1562)', async () => {
  const start = 1_800_000_000_000;
  let now = start;
  const real = Date.now; Date.now = () => now;
  try {
    const play = async (o: { file?: object; stepAfter?: number; backAfter?: number }) => {
      now = start;
      const w = harness({ party: ['lead', 'mate'], rule: 'adjacent', stages: { mq: [10, 20, 30] } });
      const lead = w.add('lead'), mate = w.add('mate') as Player & { inWorld: boolean };
      w.setJournal('lead', 'mq', 10); w.setJournal('mate', 'mq', 10);
      mate.inWorld = false;
      w.quests.expectBack([{ accountKey: mate.accountKey, accountName: 'mate', charId: mate.charId, cellKey: '0,0', stoppedAt: now - 90_000, ...o.file }]);
      now += o.stepAfter ?? 20_000;
      w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 20));
      now += o.backAfter ?? 120_000;
      mate.inWorld = true; w.quests.onCharacterBack(mate); w.quests.creditMissed(mate);
      const at = w.journalOf('mate').mq;
      assert.ok((mate.lastActivityAt ?? 0) <= now, 'nobody is at the keyboard in time to come');
      await w.close();
      return at;
    };
    assert.equal(await play({}), 20);
    assert.equal(await play({ stepAfter: 12 * 60_000 }), 20, 'a page that loads a new engine on a slow line');
    assert.equal(await play({ stepAfter: 16 * 60_000 }), 10, 'nobody waits for ever');
    assert.equal(await play({ backAfter: 31 * 60_000 }), 10, 'nor do the steps');
    assert.equal(await play({ file: { cellKey: '9,9' } }), 10, 'they were elsewhere');
    assert.equal(await play({ file: { cellKey: undefined } }), 10, 'or nowhere yet');
    assert.equal(await play({ file: { charId: 'another' } }), 10, "it was the account's other character");
    assert.equal(await play({ file: { activeAt: start - 100_000 } }), 20, 'at the keyboard as it stopped');
    assert.equal(await play({ file: { activeAt: start - 20 * 60_000 } }), 10, 'long gone from it');
  } finally { Date.now = real; }
});

test('and has the menu the step opened and the local its line set, though the leader is long past both (finding 1560)', async () => {
  let now = 1_800_000_000_000;
  const real = Date.now; Date.now = () => now;
  try {
    const w = harness({ party: ['lead', 'mate'], rule: 'adjacent', stages: { mq: [10, 20] }, locals: (_q, i) => (i === 20 ? ['givenreward'] : undefined) });
    const lead = w.add('lead'), mate = w.add('mate') as Player & { inWorld: boolean; lastInputAt?: number };
    mate.lastInputAt = now;
    w.setJournal('lead', 'mq', 10); w.setJournal('mate', 'mq', 10);
    mate.inWorld = false; w.quests.onCharacterLeft(mate);
    const reward = (value: number) => new Map<string, unknown>([['ref', { __refnum: { index: 4242, contentFile: 0 } }], ['cellKey', '0,0'], ['name', 'givenreward'], ['value', value]]) as never;
    const say = (menu?: Record<string, unknown>) => w.quests.handleEvent(lead, 'DialogueMenu', new Map<string, unknown>([['npc', 'giver_test'], ...(menu ? [['menu', new Map(Object.entries(menu))] as [string, unknown]] : [])]) as never);
    w.quests.handleEvent(lead, 'JournalEntry', entry('mq', 20));
    say({ topic: 'deed', info: 'i1', quest: 'mq', stage: 20 });
    w.quests.handleEvent(lead, 'MemberVarUpdate', reward(1));
    now += 60_000;
    say(); // answered
    w.quests.handleEvent(lead, 'MemberVarUpdate', reward(2)); // the leader's own business
    mate.inWorld = true; w.quests.onCharacterBack(mate); w.quests.creditMissed(mate);
    assert.equal(w.journalOf('mate').mq, 20);
    assert.deepEqual(w.events('mate', 'DialogueMenus').map((e) => (e.body['menus'] as { npc: string }[]).map((m) => m.npc)), [['giver_test']]);
    assert.equal(w.players.getCached('mate')?.memberVars?.['0,0']?.['c:4242:0']?.['givenreward'], 1);
    await w.close();
  } finally { Date.now = real; }
});

// Finding 466: Raven Rock's ColonyTimer counts the colony's days AND moves its settlers about, so the
// "keeps its own state only" rule (097) never started it for a friend credited CO_1 50: their colony
// stayed at its first day. An order to a named NPC on the friend's own engine is safe; one with no ref
// (it means the writer's speaker), on the player, or a fight against the player is not.
test('party credit may start a quest script that orders named actors about (finding 466)', () => {
  const client = { run: 'client' };
  const scripts = new Map([
    ['colonytimer', 'begin ColonyTimer\nshort d\nif ( day != d )\n"Gidar Verothan"->Position 1 2 3 4\n"Gidar Verothan"->AiWander 256 0 0\nset ColonyState to 2\nJournal Colony_update 10\nendif\nend'],
    ['matchmakertimer', '"Marena Gilnith"->PositionCell 1 2 3 4 "x"\nStartScript MatchMakeGoval'], ['matchmakegoval', '"Marena Gilnith"->AiTravel 1 2 3'],
    ['karrod', 'AiWander 2000 1 0\nset KarrodFightStart to 2'], ['duel', 'karrod->StartCombat Player'], ['npcduel', '"Baslod"->StartCombat "Falco Galenus"'],
    ['teleport', 'Player->PositionCell 1 2 3 4 "x"'], ['starts', 'StartScript duel'], ['world', 'set a to 1'], ['spawn', 'PlaceAtPC "x" 1 1 1'],
  ]);
  const classes = Object.fromEntries([...scripts.keys()].map((id) => [id, id === 'world' ? { run: 'world' } : client]));
  const why = (id: string): string | null => handOnBlocker(id, scripts, classes);
  for (const id of ['colonytimer', 'matchmakertimer', 'npcduel']) assert.equal(why(id), null, id);
  for (const id of ['karrod', 'duel', 'teleport', 'starts', 'world', 'spawn', 'nosuch']) assert.notEqual(why(id), null, id);
});

// Finding 467: Helseth's champion (TR_Champion 20) starts KarrodMovement, the only script that sets
// KarrodFightStart, and it fights the player: a friend credited 20 was past the line that starts it, so
// their own duel (TR_Champion 70, and TR_Blade behind it) never came. The Factor's estate (CO_Estate 40)
// is the same through the site the player picks: ColonyEstateTimer waits on Aldam's factorestate.
test('a stage that starts an engine only its writer can run stays the friend\'s own (finding 467)', () => {
  const scripts = new Map([
    ['karrodmovement', 'AiWander 1 1 1\nset KarrodFightStart to 2'],
    ['colonyestatetimer', 'if ( "Aldam Berendus".factorestate == 1 )\nset ColonyState to 31\nJournal CO_Estate 50\nendif'],
    ['colonytimer', 'set ColonyState to 2'], ['flavour', 'AiWander 1 1 1'],
  ]);
  const classes = Object.fromEntries([...scripts.keys()].map((id) => [id, { run: 'client' }]));
  const infos = new Map([
    ['info:a', { actor: 'king hlaalu helseth', result: 'Journal TR_Champion 20\nStartScript KarrodMovement' }],
    ['info:b', { actor: 'aldam berendus', result: 'Journal CO_Estate 40\nset factorestate to 1\nStartScript ColonyEstateTimer' }],
    ['info:c', { actor: 'x', result: 'Journal CO_1 50\nStartScript ColonyTimer' }], ['info:d', { actor: 'x', result: 'Journal X 20\nStartScript flavour' }],
    ['info:e', { actor: 'x', result: 'Journal Y 20' }],
  ]);
  assert.deepEqual(ownEngineStages({ 'tr_champion:20': ['info:a'], 'co_estate:40': ['info:b'], 'co_1:50': ['info:c'], 'x:20': ['info:d'], 'y:20': ['info:a', 'info:e'] },
    scripts, classes, new Set(['karrodfightstart', 'colonystate']), (k: string) => infos.get(k)),
  { tr_champion: [20], co_estate: [40] }, 'not one party credit can start, one that carries nothing on, or a stage another line writes without it');
});

// Finding 468: ColonyTimer's Colony_update stages. Friend A's fifth day set friend B's ColonyState from 3
// to 5 while B had not yet opened CO_3 (only at ColonyState 3): the Factor line was closed for good.
test('a stage the member\'s own running day timer writes is left to it (finding 468)', async () => {
  const scripts = new Map([
    ['colonytimer', 'short n\nshort was\nif ( n == 0 )\nset was to day\nset n to 1\nendif\nif ( was != day )\nset n to n + 1\nendif\nif ( n > 3 )\nset ColonyState to 5\nJournal Colony_update 30\nendif'],
    ['killcheck', 'if ( GetDeadCount "x" >= 5 )\nJournal Q 30\nendif'], ['mixed', 'Journal M 10\nif ( day > 3 )\nJournal M 10\nendif'],
    ['local', 'if ( day > 3 )\nJournal L 10\nendif'],
  ]);
  const rows = clockStages({ 'colony_update:30': ['script:colonytimer'], 'q:30': ['script:killcheck'], 'm:10': ['script:mixed'], 'l:10': ['script:local'], 'i:10': ['info:x'] },
    scripts, new Map([['local', ['some npc']]]));
  assert.deepEqual(rows, { colony_update: { 30: 'colonytimer' } }, 'not a kill count, a write outside the clock, a local script, or dialogue');
  const tables = buildEffectTables({}, { colony_update: { stages: [20, 30, 40], clock: rows.colony_update } });
  const w = harness({ party: ['lead', 'own', 'none'], rule: 'any', stages: { colony_update: [20, 30, 40] }, clock: (q, i) => tables.clockStages?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  for (const a of ['own', 'none']) (w.add(a) as { lastInputAt?: number }).lastInputAt = Date.now();
  for (const a of ['lead', 'own', 'none']) w.setJournal(a, 'Colony_update', 20);
  w.players.update('own', (d) => { d.scripts = ['colonytimer']; }, 'now');
  w.quests.handleEvent(lead, 'JournalEntry', entry('Colony_update', 30));
  assert.equal(w.journalOf('own').Colony_update, 20, 'their own timer writes it on their own fifth day');
  assert.equal(w.journalOf('none').Colony_update, 30, 'a member with no timer of their own is credited as before');
  await w.close();
});

// Finding 1290: a deadline is the character's own. Race Against the Clock (CO_9): friend A's five hours were over
// (they rested, or took the report earlier), and friend B, whose report was delivered on time (50), got A's 100
// "I have failed": Falco dismisses them and expels them from the company. The Ristaag (BM_BearHunt1 105): it was
// morning for A, and still night for B beside them.
test('a deadline that ran out on a friend\'s clock fails nobody else (finding 1290)', async () => {
  const scripts = new Map([
    ['report', 'float starthour\nfloat timepassed\nfloat timer\nshort initialized\nif ( initialized == 1 )\nset timepassed to ( gamehour - starthour )\nif ( timepassed > 5 )\nif ( GetJournalIndex "CO_9" < 50 )\nJournal CO_9 100\nendif\nendif\n'
      + 'set timer to ( timer + GetSecondsPassed )\nif ( timer >= 600 )\nif ( GetJournalIndex "CO_9" < 50 )\nJournal CO_9 100\nendif\nendif\nendif'],
    ['rolf', 'short rolftime\nif ( rolftime == 1 )\nif ( GetJournalIndex BM_BearHunt1 < 100 )\nif ( GameHour > 6 )\nJournal BM_BearHunt1 105\nendif\nendif\nendif'],
    ['night', 'if ( GameHour >= 20 )\nJournal TR_Assassins 85\nendif'],
    ['deed', 'if ( OnDeath == 1 )\nJournal D 90\nendif'],
    ['scene', 'float timer\nset timer to ( timer + GetSecondsPassed )\nif ( timer > 5 )\nJournal P 150\nendif'],
  ]);
  const writers = { 'p:150': ['script:scene'], 'co_9:100': ['script:report'], 'bm_bearhunt1:105': ['info:ristaag:1', 'script:rolf'], 'tr_assassins:85': ['script:night'], 'd:90': ['script:deed'] };
  const ends = new Set(['bm_bearhunt1:105', 'd:90', 'p:150']);
  const rows = clockStages(writers, scripts, new Map([['rolf', ['rolf long-tooth']], ['night', ['king hlaalu helseth']], ['deed', ['x']], ['scene', ['y']]]), (q: string, i: number) => ends.has(`${q}:${i}`));
  assert.deepEqual(rows, { co_9: { 100: 'report' }, bm_bearhunt1: { 105: '*' } }, 'an hour that only starts something (the assassins of the night) is shared as before; so is a death, and a scene an NPC plays by seconds');
  const tables = buildEffectTables({}, { co_9: { stages: [10, 20, 50, 60, 100, 110], clock: rows.co_9 }, bm_bearhunt1: { stages: [25, 45, 60, 80, 100, 105], clock: rows.bm_bearhunt1 } });
  const w = harness({ party: ['lead', 'beside'], rule: 'adjacent', stages: { co_9: [10, 20, 50, 60, 100, 110], bm_bearhunt1: [25, 45, 60, 80, 100, 105] },
    clock: (q, i) => tables.clockStages?.get(`${q}:${i}`) });
  const lead = w.add('lead');
  (w.add('beside') as { lastInputAt?: number }).lastInputAt = Date.now();
  w.players.update('beside', (d) => { d.scripts = ['report']; }, 'now');
  w.setJournal('lead', 'CO_9', 20); w.setJournal('beside', 'CO_9', 50);
  w.quests.handleEvent(lead, 'JournalEntry', entry('CO_9', 100));
  assert.equal(w.journalOf('beside').CO_9, 50, 'their report was on time');
  w.setJournal('lead', 'BM_BearHunt1', 45); w.setJournal('beside', 'BM_BearHunt1', 45);
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_BearHunt1', 60));
  assert.equal(w.journalOf('beside').BM_BearHunt1, 60, 'the hunt itself is shared');
  w.quests.handleEvent(lead, 'JournalEntry', entry('BM_BearHunt1', 105));
  assert.equal(w.journalOf('beside').BM_BearHunt1, 60, 'it is still night for them');
  await w.close();
});
