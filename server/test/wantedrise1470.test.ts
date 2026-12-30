// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1470: A STRANGER KILLED THE ONE YOUR QUEST SENDS YOU TO, A MOMENT BEFORE YOU CAME. The body lay there for
// four real minutes (up to three days for a Respawn-flagged one). It stands up now for whoever's quest still needs it, and
// everybody else there keeps the body. Every victim of the retail game: strangerkills1470.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { DeathScenes } from '../src/core/deathscene';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld, type Body } from './partygroup';

const FAR = '6,6', KEY = 'c:50:1';
const REFS = { [CELL]: { 'c:50:0': { id: 'outlaw', stages: ['bounty:50'] } } };
const TABLES = { 'story-kills.json': { outlaw: [{ quest: 'bounty', index: 50, source: 'info:x:1', asks: 10 }], pack_rat: [{ quest: 'rats', index: 50, source: 'info:y:1', asks: 10, n: 2 }] } };
type T = Parameters<typeof groupWorld>[0];

async function scene(t: T, tables: Record<string, unknown> = TABLES, rules?: Record<string, unknown>) {
  const was = WorldState.WANTED_RISE_MS;
  WorldState.WANTED_RISE_MS = 500;
  t.after(() => { WorldState.WANTED_RISE_MS = was; });
  const w = await groupWorld(t, rules ? { rules } : {}, REFS, tables);
  w.server.world.peerHolds = (ck) => ck === CELL; // a live simulator does (its anchors are not modelled here)
  let no = 0, asked = 0, stood = 0;
  const standing = setInterval(() => { // it stands up whom it is asked to, and says so
    const asks = eventsOf(w.peer, 'ActorRevive');
    for (; stood < asks.length; stood++) w.peer.sendEvent('ActorRevive', { ref: asks[stood]!['ref'] as { __refnum: { index: number; contentFile: number } } ?? contentRef(50), cellKey: CELL, epoch: w.epoch });
  }, 50);
  t.after(() => clearInterval(standing));
  const revives = (index = 50) => eventsOf(w.peer, 'ActorRevive').filter((b) => JSON.stringify(b).includes(`"index":${index}`)).length;
  const row = () => (w.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: Body; forkCorpses?: Record<string, { chars: string[] }> } | undefined } }).cells.getCached(CELL);
  const answer = (): void => { // the simulator reads the body it is asked about
    const asks = eventsOf(w.peer, 'ContainerSeedAsk').filter((b) => b['corpse'] !== undefined);
    for (; asked < asks.length; asked++) w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, corpse: asks[asked]!['corpse'] as number, contents: [{ id: 'iron dagger', n: 1 }] });
  };
  return {
    w, revives, row, answer,
    kill: async (by: Friend[], more: Body = {}, index = 50, rec = 'outlaw') => {
      await settle(300); // it stands before it can fall again
      await until(() => stood === eventsOf(w.peer, 'ActorRevive').length, 'up');
      await settle(100);
      w.peer.sendEvent('ActorDeath', { ref: contentRef(index), cellKey: CELL, epoch: w.epoch, deathNo: ++no, killedRecordId: rec, killerPlayerId: by[0]!.id, hitters: by.map((f) => f.id), x: 4096, y: 4096, z: 0, rotZ: 0, ...more });
      await until(() => row()?.actorDeaths?.[`c:${index}:1`] !== undefined, 'it fell');
    },
    quest: async (f: Friend, index = 10, q = 'bounty') => {
      f.c.sendEvent('JournalEntry', { questId: q, index });
      await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[q] === index, `${f.name} at ${index}`);
    },
  };
}
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[KEY]?.t;
const kills = (w: GroupWorld, f: Friend, rec = 'outlaw') => w.server.playerStore.getCached(f.charId)?.kills?.[rec] ?? 0;
let op = 0;
const take = async (f: Friend, itemId: string, what: 'take' | 'put' = 'take'): Promise<boolean> => {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: what, itemId, n: 1 });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
};

test('finding 1470: it rises for the one whose quest needs it; the killer keeps body, loot and credit, a bystander the body', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer'), idle = await w.join('Idle');
  await s.kill([killer]);
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [{ id: 'iron dagger', n: 1 }, { id: 'gold_001', n: 30 }] });
  await settle();
  assert.equal(await take(killer, 'iron dagger'), true);
  await settle(5000);
  assert.equal(s.revives(), 0, 'nobody here needs it');
  const holder = await w.join('Holder');
  for (const f of [killer, idle]) f.c.inbox.events.length = 0;
  await s.quest(holder);
  await until(() => s.revives() > 0, 'it stands up', 8000);
  await until(() => fact(w, idle) === 'dead', 'lent');
  await until(() => eventsOf(holder.c, 'ActorRevive').length > 0, 'the holder sees it stand');
  await settle(1000);
  for (const f of [killer, idle]) assert.deepEqual(f.c.inbox.events.filter((e) => (e.name === 'ObjectEnabled' || e.name === 'ActorRevive') && JSON.stringify(e.value).includes('"index":50')).map((e) => e.name), [], `${f.name}: the body lies on, neither gone nor up`);
  assert.deepEqual([fact(w, killer), fact(w, idle), fact(w, holder)], ['dead', 'dead', undefined], 'only the holder has it before them');
  assert.deepEqual([kills(w, killer), kills(w, idle), kills(w, holder)], [1, 0, 0], 'nobody is given a kill');
  assert.deepEqual([await take(killer, 'iron dagger'), await take(killer, 'gold_001')], [false, true], 'the killer goes on searching: what they took is gone, the rest is there');
  // The holder's own kill counts, and the need ends with it.
  const had = s.revives();
  await s.kill([holder]);
  await until(() => kills(w, holder) === 1, 'their kill');
  assert.equal(fact(w, holder), 'dead');
  await settle(5000);
  assert.equal(s.revives(), had, 'one death each: it does not rise again');
  // What a bystander was lent goes when they leave.
  await w.walk(idle, FAR);
  await until(() => fact(w, idle) === undefined, 'nothing stays with the bystander', 8000);
  assert.equal(fact(w, killer), 'dead', 'the killer\'s stays');
});

test('finding 1470: a quest that does not ask yet, or no longer, wakes nobody; nor does one that needs two when two are done', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer'), early = await w.join('Early'), late = await w.join('Late'), rats = await w.join('Rats');
  await s.quest(early, 5); await s.quest(late, 50); await s.quest(rats, 10, 'rats');
  await s.kill([killer]);
  await settle(5000);
  assert.equal(s.revives(), 0);
  await s.kill([rats], { respawns: true }, 61, 'pack_rat');
  await until(() => s.revives(61) > 0, 'one of two: still needed', 8000);
  await until(() => s.row()?.actorDeaths?.['c:61:1'] === undefined, 'gone from the list');
  await s.kill([rats], { respawns: true }, 62, 'pack_rat');
  await settle(5000);
  assert.equal(kills(w, rats, 'pack_rat'), 2);
  assert.equal(s.revives(62), 0, 'two of two');
});

test('finding 1470: two who come together get one, and each their kill; a friend of the holder fights beside them', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer');
  await s.kill([killer]);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), mate = await w.join('Mate');
  w.party(a, mate);
  await s.quest(a); await s.quest(b);
  await until(() => s.revives() > 0, 'it stands up', 8000);
  await settle(3000);
  assert.deepEqual([a, b, mate].map((f) => fact(w, f)), [undefined, undefined, undefined], 'all three have it before them');
  assert.equal(w.server.world.variants.inCell(CELL).length, 0, 'the one shared actor, no copies');
  await s.kill([a, mate]);
  await until(() => fact(w, a) === 'dead', 'theirs');
  if (fact(w, b) !== 'dead') await until(() => s.row()?.actorDeaths?.[KEY] === undefined, 'it rises once more for the second', 8000);
  await s.kill([b]);
  await until(() => kills(w, b) === 1, 'the second has their kill too');
});

test('finding 1470: killed by the holder\'s own party: the credit stands and nothing rises', async (t) => {
  const s = await scene(t), { w } = s;
  const a = await w.join('Avis'), mate = await w.join('Mate');
  w.party(a, mate);
  await s.quest(a);
  w.awake(a); w.awake(mate);
  await s.kill([mate]);
  await until(() => kills(w, a) === 1, 'the friend\'s kill is the holder\'s');
  await settle(5000);
  assert.deepEqual([fact(w, a), fact(w, mate), s.revives()], ['dead', 'dead', 0]);
});

test('finding 1470: one that respawns by itself: up for the holder although its killer stands there, and once when its time has come', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer');
  await s.kill([killer], { respawns: true });
  const a = await w.join('Avis');
  await s.quest(a);
  await until(() => s.revives() > 0, 'it stands up', 8000);
  assert.equal(fact(w, killer), 'dead', 'the killer keeps the body before them');
  w.server.api.world.advanceTime(80);
  await settle(500);
  const had = s.revives();
  await w.walk(a, FAR); await w.walk(a, CELL);
  await settle(5000);
  assert.equal(s.revives(), had, 'its own time passing stands up no second one');
  await w.walk(killer, FAR);
  await until(() => fact(w, killer) === undefined, 'back for the killer as in the original', 8000);
});

test('finding 1470: twenty holders one after another leave one body to search and no copies', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer');
  await s.kill([killer]);
  for (let i = 0; i < 20; i++) {
    const f = await w.join(`Holder${String.fromCharCode(65 + i)}`);
    await s.quest(f);
    await until(() => s.row()?.actorDeaths?.[KEY] === undefined, `up for ${f.name}`, 10_000);
    s.answer();
    await s.kill([f]);
    await until(() => kills(w, f) === 1, `${f.name}'s kill`);
    if (i % 2) await w.walk(f, FAR);
  }
  const rows = Object.values(s.row()?.forkCorpses ?? {});
  assert.ok(rows.length <= 1 && (rows[0]?.chars.length ?? 0) <= WorldState.MAX_FORK_CORPSE_CHARS, `${rows.length} bodies`);
  assert.equal(w.server.world.variants.inCell(CELL).length, 0);
});

test('finding 1470 and 1430: a killer who left before the script read the death sees it once more, and the holder\'s stands on', async (t) => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = [1500, 200, 200, 100];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = was; });
  const s = await scene(t, { 'story-kills.json': { outlaw: [{ quest: 'bounty', index: 50, source: 'script:outlawscript' }] }, 'client-local-refs.json': { [CELL]: { 'c:50:0': 'outlawscript' } } }), { w } = s;
  const killer = await w.join('Killer');
  await s.quest(killer);
  await s.kill([killer]);
  await until(() => fact(w, killer) === 'dead', 'theirs');
  await w.walk(killer, FAR);
  const a = await w.join('Avis');
  await s.quest(a);
  await until(() => s.revives() > 0, 'up for the holder', 8000);
  await settle(500);
  const had = s.revives();
  for (const c of [killer.c, a.c]) c.inbox.events.length = 0;
  await w.walk(killer, CELL);
  await until(() => eventsOf(killer.c, 'ActorDeath').some((b) => JSON.stringify(b).includes('"index":50')), 'the killer sees it die again', 6000);
  await settle(5000);
  assert.deepEqual([eventsOf(a.c, 'ActorDeath').length, s.revives(), fact(w, killer), fact(w, a)], [0, had, 'dead', undefined]);
  assert.equal(s.row()?.actorDeaths?.[KEY], undefined, 'alive in the shared world');
});

test('findings 1470, 1720, 1721: half looted, something of a bystander on it, and then somebody whose quest needs it: one body each, nothing twice, nothing lost', async (t) => {
  const s = await scene(t), { w } = s;
  const killer = await w.join('Killer'), idle = await w.join('Idle');
  await s.kill([killer]);
  const body = [{ id: 'iron dagger', n: 1 }, { id: 'gold_001', n: 1 }];
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: body });
  await settle();
  assert.equal(await take(killer, 'iron dagger'), true);
  assert.equal(await take(idle, 'silver spear', 'put'), true);
  await s.quest(await w.join('Holder'));
  await until(() => s.revives() > 0, 'it stands up', 8000);
  await until(() => fact(w, idle) === 'dead', 'lent');
  await settle(500);
  assert.deepEqual([await take(killer, 'iron dagger'), await take(killer, 'gold_001'), await take(killer, 'gold_001'), await take(killer, 'silver spear')], [false, true, false, false]);
  const doc = () => s.row() as unknown as { leftOn?: Record<string, Record<string, { id: string; n: number }[]>>; forkCorpses?: Record<string, { chars: string[] }> };
  assert.equal(doc().leftOn, undefined, 'it lies on the body they were lent, and nowhere else');
  await w.walk(idle, FAR);
  await until(() => fact(w, idle) === undefined, 'the loan ends', 8000);
  await until(() => doc().leftOn !== undefined, 'he carries it');
  assert.deepEqual(doc().leftOn, { [KEY]: { [idle.charId]: [{ id: 'silver spear', n: 1 }] } });
  assert.deepEqual(doc().forkCorpses?.[KEY]?.chars, [killer.charId]);
  // Their own kill later: theirs again, once.
  await w.walk(idle, CELL);
  await s.kill([idle]);
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: body });
  await settle();
  assert.deepEqual([await take(idle, 'silver spear'), await take(idle, 'silver spear'), await take(idle, 'iron dagger')], [true, false, true]);
});

// His death is no stage of any quest; the thing on him is (Sul-Senipul's bow, Dahrk Mezalf's ring). He lay there for three days of the
// world's clock (2.4 hours of ours), without the thing, for everybody who came after the first.
test('finding 1849: one who carries what a quest asks for rises for whoever has yet to get it, and for everybody else after two hours', async (t) => {
  const s = await scene(t, { 'content-table.json': { questItems: ['old_bow'], questCarriers: { wraith: ['old_bow'] }, itemAsks: { old_bow: [['rite', 45, 40]] } } }), { w } = s;
  const at = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.['c:52:1']?.t;
  const first = await w.join('First'), early = await w.join('Early'), has = await w.join('Has');
  await s.quest(early, 30, 'rite'); await s.quest(has, 40, 'rite');
  w.server.playerStore.update(has.charId, (d) => { d.inventory = [...(d.inventory ?? []), { id: 'old_bow', n: 1 }]; });
  const seed = (): void => { w.peer.sendEvent('ContainerOpen', { ref: contentRef(52), cellKey: CELL, contents: [{ id: 'old_bow', n: 1 }, { id: 'gold_001', n: 3 }] }); };
  await s.kill([first], {}, 52, 'wraith'); seed();
  await settle(5000);
  assert.equal(s.revives(52), 0, 'one is not asked for it yet, the other has it');
  assert.equal(at(first), 'dead', 'he stays dead for who killed him, as in the original');
  const holder = await w.join('Holder');
  await s.quest(holder, 40, 'rite');
  await until(() => s.revives(52) > 0, 'he stands up for the one who needs the bow', 8000);
  await until(() => s.row()?.actorDeaths?.['c:52:1'] === undefined, 'nobody lies there');
  await s.kill([holder], {}, 52, 'wraith'); seed();
  await until(() => kills(w, holder, 'wraith') === 1, 'their kill');
  const had = s.revives(52);
  await settle(5000);
  assert.equal(s.revives(52), had, 'their turn is over');
  // Nobody else needs him: the four minutes of any quest's enemy, not three days.
  w.server.api.world.advanceTime(2.1);
  const next = await w.join('Next');
  await until(() => s.revives(52) > had, 'two hours are over', 8000);
  assert.deepEqual([at(first), at(holder), at(next)], ['dead', 'dead', undefined]);
});

// Finding 1605: HE IS STRANGERS' KILL, AND YOUR QUEST HAS YOU TALK TO HIM. Krish the riekling attacks on sight like the rest of his
// kind, so he dies in the shared world; Bloodmoon's main quest has you speak with him first.
const TALKS = { ...TABLES, 'story-talk.json': { outlaw: [['parley', 30, 74]] } };
test('finding 1605: somebody strangers killed stands up for whoever has to talk to them, who was there or came later', async (t) => {
  const s = await scene(t, TALKS), { w } = s;
  const killer = await w.join('Killer'), there = await w.join('There'), idle = await w.join('Idle');
  await s.quest(there, 40, 'parley');
  await s.kill([killer]);
  s.answer();
  await until(() => s.revives() > 0, 'they stand up', 8000);
  s.answer();
  await until(() => eventsOf(there.c, 'ActorRevive').length > 0, 'and the one who has to talk to them sees it');
  await until(() => fact(w, idle) === 'dead', 'lent');
  await settle(1000);
  assert.deepEqual([fact(w, killer), fact(w, idle), fact(w, there)], ['dead', 'dead', undefined], 'the killer and the bystander keep the body');
  await s.kill([await w.join('Second')]);
  const late = await w.join('Late');
  await s.quest(late, 30, 'parley');
  const had = s.revives();
  await until(() => s.revives() > had, 'once more', 8000);
  assert.deepEqual([fact(w, there), fact(w, late)], [undefined, undefined]);
});

test('finding 1605: nobody stands up for a quest not begun, before its talk, past it, or for the killer', async (t) => {
  const s = await scene(t, TALKS), { w } = s;
  const killer = await w.join('Killer'), before = await w.join('Before'), past = await w.join('Past');
  await w.join('Fresh');
  await s.quest(killer, 40, 'parley'); await s.quest(before, 20, 'parley'); await s.quest(past, 80, 'parley');
  await s.kill([killer]);
  await settle(5000);
  assert.equal(s.revives(), 0);
});

// Finding 2450: THE KILLER IS YOUR OWN FRIEND, AND YOU LEAD. He stood by, so the death was not his (finding 1180): he counted as one who waits for the dead man.
// The killer sees the leader's world: he stood up before both of them, attacked, and fell again with a full pack, for as long as the leader stood there.
const full = (w: GroupWorld): void => { w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [{ id: 'iron dagger', n: 1 }] }); };
const friends = async (t: T, tables: Record<string, unknown> = TALKS) => {
  const s = await scene(t, tables), { w } = s, p = await w.join('Talker'), k = await w.join('Killer');
  w.party(p, k);
  await s.quest(p, 40, 'parley');
  await settle(2500); // the party stands in the leader's world
  await s.kill([k]);
  full(w);
  assert.ok(await take(k, 'iron dagger'), 'the first body is the killer\'s');
  return { s, w, p, k };
};
const stands = (w: GroupWorld, f: Friend) => w.server.world.refPresentFor(f.me, CELL, KEY) && (w.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: Body } | undefined } }).cells.getCached(CELL)?.actorDeaths?.[KEY] === undefined;

test('finding 2450: a friend you lead kills the one you have to talk to: he stays down for two hours, not four seconds, and then he is there', async (t) => {
  const { s, w, p, k } = await friends(t);
  await settle(7000);
  assert.equal(s.revives(), 0, 'nobody stands up again and again');
  assert.deepEqual([fact(w, p), fact(w, k)], [undefined, 'dead']);
  w.server.api.world.advanceTime(1.8);
  await settle(3000);
  assert.equal(s.revives(), 0, 'not before the two hours');
  w.server.api.world.advanceTime(0.3);
  await until(() => s.revives() > 0 && stands(w, p), 'he is there for the talk', 8000);
  // He attacks, and the friend kills him again: no quicker than the first time.
  for (let i = 0; i < 2; i++) {
    const had = s.revives();
    await s.kill([k]);
    await settle(5000);
    assert.equal(s.revives(), had, `down again, time ${i + 2}`);
    w.server.api.world.advanceTime(2.1);
    await until(() => s.revives() > had && stands(w, p), 'and there again after two hours', 8000);
  }
});

for (const how of ['leaves the party', 'logs out'] as const) test(`finding 2450: the killer ${how}: he comes for the leader within the usual two hours, and not at once`, async (t) => {
  const { s, w, p, k } = await friends(t);
  if (how === 'logs out') k.c.close(); else w.server.social.partyLeave(k.me.accountKey);
  await settle(7000);
  assert.equal(s.revives(), 0, 'or leaving and coming back would be a way to a new body every few seconds');
  w.server.api.world.advanceTime(2.1);
  await until(() => s.revives() > 0 && stands(w, p), 'he is there for the talk', 8000);
});

test('finding 2450: a stranger waits as well: he stands up for the stranger at once, and for the leader after the two hours, who need not go away for it', async (t) => {
  const s = await scene(t, TALKS), { w } = s, p = await w.join('Talker'), k = await w.join('Killer'), other = await w.join('Other');
  w.party(p, k);
  await s.quest(p, 40, 'parley'); await s.quest(other, 40, 'parley');
  await settle(2500);
  await s.kill([k]);
  full(w);
  await until(() => s.revives() > 0 && stands(w, other), 'for the stranger', 8000);
  await settle(500);
  assert.deepEqual([stands(w, p), stands(w, k)], [false, false], 'and does not attack the killer again');
  w.server.api.world.advanceTime(1.8);
  await settle(3000);
  assert.equal(stands(w, p), false);
  w.server.api.world.advanceTime(0.3);
  await until(() => stands(w, p), 'he is there for the leader, who stood there all the time', 8000);
  assert.equal(w.server.playerStore.getCached(p.charId)?.respawnDue, undefined);
  assert.deepEqual([fact(w, k), stands(w, other)], ['dead', true]);
});

test('findings 2270 and 2450: partyTarget = "story": the leader has him dead for good, the friend must talk to him, and he attacks: down for two hours each time, nothing more for the leader', async (t) => {
  const s = await scene(t, TALKS, { partyTarget: 'story' }), { w } = s, lead = await w.join('Hero'), friend = await w.join('Talker');
  assert.equal(w.server.phaseFacts.set(lead.charId, CELL, KEY, { t: 'dead' }), true);
  w.server.playerStore.update(lead.charId, (d) => { (d.kills ??= {})['outlaw'] = 1; }, 'now');
  await s.quest(friend, 40, 'parley');
  w.party(lead, friend);
  const seen = (f: Friend) => w.server.partyPhase.worldOf(f.me, CELL);
  await until(() => seen(lead) === friend.charId && stands(w, friend), 'he stands there for both');
  for (let i = 0; i < 2; i++) {
    const had = s.revives();
    w.awake(lead); w.awake(friend);
    await s.kill([lead]); // he attacks on sight: a death in the world everybody shares
    full(w);
    assert.equal(await take(lead, 'iron dagger'), false, 'the leader had his body long ago');
    await settle(6000);
    assert.equal(s.revives(), had, 'he does not stand up again every few seconds');
    w.server.api.world.advanceTime(2.1);
    await until(() => s.revives() > had && stands(w, friend), 'there again for the talk', 8000);
    assert.deepEqual([kills(w, lead), kills(w, friend), fact(w, lead), fact(w, friend)], [1, 0, 'dead', undefined]);
  }
  w.server.social.partyLeave(friend.me.accountKey);
  await until(() => seen(lead) === lead.charId, 'the leader\'s own world');
  assert.equal(stands(w, lead), false, 'where he is dead');
});

test('finding 2450: strangers at the same stage, no party: each is served at once, as before', async (t) => {
  const s = await scene(t, TALKS), { w } = s, p = await w.join('Talker'), k = await w.join('Killer');
  await s.quest(p, 40, 'parley');
  await s.kill([k]);
  s.answer();
  await until(() => s.revives() > 0 && stands(w, p), 'he stands up', 8000);
  assert.equal(stands(w, k), false);
});

test('finding 2450: the same for what he carries: the report your quest asks for, and a word he has for it', async (t) => {
  const { s, w, p } = await friends(t, { ...TALKS, 'content-table.json': { questItems: ['old_bow'], questCarriers: { outlaw: ['old_bow'] }, itemAsks: { old_bow: [['parley', 45, 40]] } } });
  const mine = fact(w, p);
  await settle(7000);
  assert.equal(s.revives(), 0, `the leader's: ${String(mine)}`);
});

test('finding 2451: with several dead beside them a player\'s journal is read once in a pass, and anew in the next', async (t) => {
  const TALK4 = { ...TABLES, 'story-talk.json': Object.fromEntries(['a', 'b', 'c', 'd'].map((x) => [`${x}_dead`, [['parley', 30, 74]]])) };
  const s = await scene(t, TALK4), { w } = s, p = await w.join('Talker');
  const doc = w.server.playerStore.getCached(p.charId)!, W = w.server.world as unknown as { sweepDueResets(): void; wantersOf(c: string, k: string, d: unknown): unknown[]; cells: { getCached(c: string): { actorDeaths?: Body } } };
  let read = 0;
  const journal: Record<string, number> = { Parley: 10 };
  doc.journal = new Proxy(journal, { ownKeys: (j) => { read++; return Reflect.ownKeys(j); } });
  const dead = Object.fromEntries(['a', 'b', 'c', 'd'].map((x, i) => [`c:${900 + i}:1`, { deathNo: 1, atH: 1, rec: `${x}_dead`, by: [] }]));
  W.cells.getCached(CELL).actorDeaths = dead;
  read = 0;
  W.sweepDueResets();
  assert.equal(read, 1, 'once for the four of them');
  assert.equal(W.wantersOf(CELL, 'c:900:1', dead['c:900:1']).length, 0);
  journal['Parley'] = 40;
  assert.equal(W.wantersOf(CELL, 'c:900:1', dead['c:900:1']).length, 1, 'outside the pass nothing old is kept');
  read = 0;
  W.sweepDueResets();
  assert.ok(read >= 1, 'and the next pass looks again');
});
