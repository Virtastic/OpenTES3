// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2270: THE HERO TAKES A BEGINNER ALONG. In the leader's world Caius Cosades has long left; the friend who carries the
// package for him walks in with them and finds an empty house. With [rules] partyTarget = "story" the room is the friend's while somebody
// stands there in their world, and not in the leader's, who has the next word of a quest of theirs. "leader" (the default) and "needed" as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const FAR = '6,6', KEY = 'c:50:1';
const REFS = { [CELL]: { 'c:50:0': { id: 'spymaster', stages: ['gone:1'], ops: ['disable'] }, 'c:51:0': { id: 'elder', stages: ['camp:90'], ops: ['disable'] } }, [FAR]: { 'c:52:0': { id: 'guide', stages: ['trek:10'], ops: ['disable'] } } };
const TABLES = { 'story-talk.json': { spymaster: [['orders', 5, 13], ['new_job', 0, 0]], elder: [['camp', 10, 20]], guide: [['trek', 10, 20]] } };
type T = Parameters<typeof groupWorld>[0];
const world = (t: T, partyTarget?: string) => groupWorld(t, partyTarget ? { rules: { partyTarget } } : {}, REFS, TABLES);
const quest = async (w: GroupWorld, f: Friend, q: string, index: number): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId: q, index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[q] === index, `${f.name}: ${q} ${index}`);
};
const seen = (w: GroupWorld, f: Friend): string | undefined => w.server.partyPhase.worldOf(f.me, CELL);
const gone = (w: GroupWorld, f: Friend, key = KEY): void => { assert.equal(w.server.phaseFacts.set(f.charId, CELL, key, { t: 'disabled' }), true); };

for (const rule of [undefined, 'needed']) test(`2270: ${rule ?? 'unset'}: the friend stands in the leader's world, where he has left`, async (t) => {
  const w = await world(t, rule), lead = await w.join('Lead'), friend = await w.join('Friend');
  gone(w, lead); await quest(w, friend, 'orders', 5);
  w.party(lead, friend);
  await settle(2500);
  assert.deepEqual([seen(w, lead), seen(w, friend)], [lead.charId, lead.charId]);
});

test('2270: "story": the room is the friend\'s while they have a word to hear there, and the leader\'s again when they go', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  gone(w, lead); await quest(w, friend, 'orders', 5);
  w.party(lead, friend);
  await until(() => seen(w, lead) === friend.charId && seen(w, friend) === friend.charId, 'both in the friend\'s world');
  await until(() => eventsOf(lead.c, 'ObjectEnabled').some((e) => e['enabled'] === true && JSON.stringify(e['ref']).includes('"index":50')), 'he stands on the leader\'s screen');
  // He has said it: nothing is torn away while they stand there; when the friend goes the leader sees their own world.
  await quest(w, friend, 'orders', 14);
  await settle(2500);
  assert.equal(seen(w, friend), friend.charId);
  await w.walk(friend, FAR);
  await until(() => seen(w, lead) === lead.charId, 'the leader\'s own world');
  assert.equal(w.server.playerStore.getCached(lead.charId)?.facts?.[CELL]?.[KEY]?.t, 'disabled', 'their own story is as it was');
});

test('2270: "story": who would only begin a quest counts too; who has nothing to hear, or whose own world lacks them as well, does not', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  gone(w, lead); await quest(w, friend, 'orders', 14); await quest(w, friend, 'new_job', 1);
  w.party(lead, friend);
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'nothing left to hear');
  gone(w, friend, 'c:51:1'); await quest(w, friend, 'camp', 10); gone(w, lead, 'c:51:1');
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'gone for the friend too');
  const late = await w.join('Late');
  w.server.social.partyInvite(lead.me, late.me.accountKey); w.server.social.partyAccept(late.me, lead.me.accountKey);
  await until(() => seen(w, lead) === late.charId, 'a newcomer who could begin with him');
});

test('2270: "story": somebody nobody sees before a quest shows them: the leader has never had that quest', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  await quest(w, friend, 'camp', 10);
  w.party(lead, friend);
  await settle(2500);
  assert.equal(seen(w, friend), lead.charId, 'he stands there for everybody');
  w.peer.sendEvent('ObjectEnabled', { ref: contentRef(51), cellKey: CELL, enabled: false, script: 'startup' });
  await until(() => w.server.world.hiddenInBase(CELL, 'c:51:1'), 'his own script hides him');
  assert.equal(w.server.phaseFacts.set(friend.charId, CELL, 'c:51:1', { t: 'enabled' }), true);
  await until(() => seen(w, lead) === friend.charId, 'and the friend\'s quest has shown him to the friend');
});

for (const who of ['the leader', 'the friend'] as const) test(`2270: "story": somebody whom his own script shows by the journal, and ${who} is the one whose quest has shown him`, async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend'), one = who === 'the leader' ? lead : friend;
  await quest(w, one, 'camp', 10); // nothing about him in the world everybody shares, as with J'Saddha
  assert.equal(w.server.phaseFacts.set(one.charId, CELL, 'c:51:1', { t: 'enabled' }), true);
  w.party(lead, friend);
  await until(() => seen(w, lead) === one.charId && seen(w, friend) === one.charId, 'in the world of who needs him');
  await settle(2500);
  assert.equal(seen(w, friend), one.charId, 'and it stays so');
});

test('2270: "story": somebody whom the friend\'s own quest has brought here from another cell', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  await quest(w, friend, 'trek', 10);
  assert.equal(w.server.phaseFacts.set(friend.charId, FAR, 'c:52:1', { t: 'moved', cell: CELL, pos: [100, 100, 0], rot: [0, 0, 0] }), true);
  w.party(lead, friend);
  await until(() => seen(w, lead) === friend.charId && seen(w, friend) === friend.charId, 'both in the friend\'s world');
});

/** The leader killed him some time ago. */
const killedBefore = (w: GroupWorld, f: Friend): void => {
  assert.equal(w.server.phaseFacts.set(f.charId, CELL, KEY, { t: 'dead' }), true);
  w.server.playerStore.update(f.charId, (d) => { (d.kills ??= {})['spymaster'] = 1; }, 'now');
};
const kills = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.kills?.['spymaster'] ?? 0;
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[KEY]?.t;
/** `who` strikes him down in a private fight. */
const strike = async (w: GroupWorld, who: Friend): Promise<void> => {
  w.blow(who, 50, 'spymaster');
  await until(() => w.server.forks.all().some((f) => f.cellKey === CELL && f.actors.has(KEY)), 'the private fight');
  const fight = w.server.forks.all().find((f) => f.cellKey === CELL && f.actors.has(KEY))!;
  w.copyDies(fight.phase, 50, who, 'spymaster');
  await until(() => !w.server.forks.all().some((f) => f.actors.get(KEY)?.state === 'live'), 'he fell');
};

test('2270: "story": two beginners: who is in the middle of a quest comes before who could only begin one; then the other', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), early = await w.join('Early'), later = await w.join('Later');
  gone(w, lead); gone(w, lead, 'c:51:1'); gone(w, later);
  w.party(lead, early);
  await until(() => seen(w, lead) === early.charId, 'the first one could begin with the spymaster');
  await quest(w, later, 'camp', 10); await quest(w, early, 'camp', 90);
  w.party(lead, later);
  await until(() => seen(w, early) === later.charId && seen(w, lead) === later.charId, 'the room is theirs who are in the middle of one');
  await quest(w, later, 'camp', 30);
  await until(() => seen(w, later) === early.charId && seen(w, lead) === early.charId, 'then the first one\'s again');
});

test('2270: "story": the leader strikes down the one only the friend needs: the friend keeps him (2271), the leader gets nothing twice', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  killedBefore(w, lead); await quest(w, lead, 'orders', 90); await quest(w, friend, 'orders', 5);
  w.party(lead, friend);
  await until(() => seen(w, lead) === friend.charId, 'in the friend\'s world');
  w.awake(lead); w.awake(friend);
  await strike(w, lead);
  assert.equal(kills(w, friend), 0);
  await w.walk(friend, FAR);
  await until(() => fact(w, friend) === undefined, 'he lives for the friend');
  await w.walk(friend, CELL);
  await until(() => seen(w, lead) === friend.charId, 'and the room is the friend\'s again');
  assert.deepEqual([fact(w, lead), kills(w, lead)], ['dead', 1], 'and is as dead for the leader as before');
  assert.equal(w.server.playerStore.getCached(friend.charId)?.journal?.['orders'], 5);
});

test('2270: "story": the friend leaves the party in the middle of the talk: he stays before them; the leader is back in their own world', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend'), stranger = await w.join('Stranger');
  gone(w, lead); await quest(w, friend, 'orders', 5);
  stranger.c.inbox.events.length = 0;
  w.party(lead, friend);
  await until(() => seen(w, lead) === friend.charId, 'in the friend\'s world');
  friend.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: CELL, want: true });
  await until(() => w.server.quests.holdsDialogue(friend.id), 'they talk');
  friend.c.inbox.events.length = 0;
  w.server.social.partyLeave(friend.me.accountKey);
  await until(() => seen(w, lead) === lead.charId, 'the leader\'s own world');
  await settle(2500);
  assert.equal(seen(w, friend), friend.charId);
  assert.equal(w.server.quests.holdsDialogue(friend.id), true, 'the talk goes on');
  assert.deepEqual(eventsOf(friend.c, 'ObjectEnabled').filter((e) => e['enabled'] === false), [], 'nobody vanished before them');
  assert.equal(seen(w, stranger), stranger.charId);
  assert.deepEqual(eventsOf(stranger.c, 'ObjectEnabled'), [], 'a stranger in the room is told nothing');
});

test('2270: "story": not when the leader needs somebody the friend no longer has', async (t) => {
  const w = await world(t, 'story'), lead = await w.join('Lead'), friend = await w.join('Friend');
  gone(w, lead); await quest(w, friend, 'orders', 5);
  gone(w, friend, 'c:51:1'); await quest(w, lead, 'camp', 10);
  w.party(lead, friend);
  await settle(2500);
  assert.deepEqual([seen(w, lead), seen(w, friend)], [lead.charId, lead.charId], 'the leader would lose their own next word');
});

for (const why of ['wanted', 'fails', 'over'] as const) test(`2270: "story": the friend lacks somebody whose death ${({ wanted: 'the leader\'s quest wants: it comes first', fails: 'would only end it badly: nobody\'s quarry', over: 'would come after its end: nobody\'s quarry' })[why]}`, async (t) => {
  const more = { 'victim-refs.json': { [CELL]: { 'c:51:0': 'elder' } }, 'story-kills.json': { elder: [{ quest: 'oath', index: 120, source: 'script:elderscript', ...(why === 'fails' ? { fails: true } : {}) }] },
    'phase-quests.json': { oath: { name: 'o', kind: 'side', stages: [10, 100, 120], branches: why === 'over' ? [100, 120] : [120] } }, 'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} } };
  const w = await groupWorld(t, { rules: { partyTarget: 'story' } }, REFS, { ...TABLES, ...more }), lead = await w.join('Lead'), friend = await w.join('Friend');
  gone(w, lead); await quest(w, friend, 'orders', 5);
  gone(w, friend, 'c:51:1'); await quest(w, lead, 'oath', 100);
  w.party(lead, friend);
  if (why !== 'wanted') await until(() => seen(w, lead) === friend.charId, 'the friend has their word');
  await settle(2500);
  assert.equal(seen(w, friend), why === 'wanted' ? lead.charId : friend.charId);
});
