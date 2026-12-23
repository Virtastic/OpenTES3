// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1180: FRIENDS ON OPPOSITE SIDES. Avis' quest wants somebody dead who still has a story to tell
// Brannoc (Fighters Guild against Thieves Guild, a house that wipes out an Ashlander camp). Brannoc only stands by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40';
const TABLES = {
  // fg_kill 100 is reached through the boss's death; tg_job 200 is the ending for a giver who died.
  'story-kills.json': { boss: [{ quest: 'fg_kill', index: 100, source: 't' }, { quest: 'tg_job', index: 200, source: 't' }], thug: [{ quest: 'fg_kill', index: 100, source: 't' }] },
  // the boss gives tg_job (0 -> 10) and hears its end (10 -> 100)
  'story-talk.json': { boss: [['tg_job', 0, 9], ['tg_job', 10, 99]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': {
    fg_kill: { name: 'k', kind: 'faction', stages: [10, 100], branches: [100] },
    tg_job: { name: 'j', kind: 'faction', stages: [10, 100, 200], branches: [100, 200], byDeath: [200] },
  },
};
const tag = (w: GroupWorld, f: Friend) => w.server.world.avatarPhaseKey(f.me, CELL);
const fact = (w: GroupWorld, f: Friend, ref = X) => w.server.world.viewerFacts?.(f.charId, CELL)?.[ref];
const counted = (f: Friend, id = 'boss') => eventsOf(f.c, 'WorldKillCount').some((v) => v['refId'] === id);
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };
/** `who` kills the actor in a private fight; `helpers` land a blow each. */
async function kill(w: GroupWorld, who: Friend, recordId = 'boss', helpers: Friend[] = []): Promise<void> {
  w.blow(who, 50, recordId);
  await until(() => w.server.forks.size === 1, 'the fight started');
  const f = w.server.forks.all()[0]!;
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: f.phase, deathNo: 1, killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id,
    killedRecordId: recordId, hitters: [who, ...helpers].map((h) => h.id) });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}

for (const leads of ['the killer', 'the other']) {
  test(`finding 1180: a friend who stood by keeps the quest giver my quest had me kill (${leads} leads)`, async (t) => {
    const w = await groupWorld(t, {}, {}, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (leads === 'the killer') w.party(a, b); else w.party(b, a);
    await journal(a, 'fg_kill', 10);
    await journal(b, 'tg_job', 10);
    await kill(w, a);
    assert.deepEqual(fact(w, a), { t: 'dead' }, 'Avis killed him');
    assert.equal(counted(a), true, 'and it counts for Avis');
    assert.equal(counted(b), false, 'the kill is not Brannoc\'s');
    assert.equal(tag(w, a), tag(w, b), 'they still stand in one world: nobody rises before their eyes');
    assert.deepEqual(fact(w, b), { t: 'dead' }, 'Brannoc sees the body as long as they stay');
    await w.walk(b, FAR);
    await until(() => fact(w, b) === undefined, 'he stands again in Brannoc\'s own story');
    assert.deepEqual(fact(w, a), { t: 'dead' }, 'and stays dead in Avis\'s');
  });
}

test('finding 1180: the friend who stood by changes to another party over the body: he lives for them and for their new friend', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b);
  await journal(a, 'fg_kill', 10);
  await journal(b, 'tg_job', 10);
  await journal(c, 'tg_job', 10);
  await kill(w, a);
  w.server.social.partyLeave(b.me.accountKey);
  w.party(c, b);
  await settle(2500);
  assert.equal(w.server.partyPhase.worldOf(b.me, CELL), c.charId, 'Brannoc sees the world of Cyra now');
  assert.equal(fact(w, c), undefined, 'where he never died');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'and he lives in Brannoc\'s');
  assert.deepEqual([fact(w, a), fact(w, c)], [{ t: 'dead' }, undefined]);
});

test('finding 1180: who struck a blow, who is on the same quest and who has no story with the dead share the kill as before', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  w.party(a, b, c, d);
  await journal(a, 'fg_kill', 10); // it is Avis's quest
  await journal(b, 'tg_job', 10); // strikes all the same
  await journal(c, 'tg_job', 10); await journal(c, 'fg_kill', 10); // both quests: the order is Cyra's too
  await journal(d, 'tg_job', 10); await journal(d, 'tg_job', 100); // done with him
  await kill(w, a, 'boss', [b]);
  for (const f of [a, b, c, d]) { assert.deepEqual(fact(w, f), { t: 'dead' }, f.name); assert.equal(counted(f), true, f.name); }
  for (const f of [b, c, d]) await w.walk(f, FAR);
  await settle(4500); // two sweeps
  for (const f of [a, b, c, d]) assert.deepEqual(fact(w, f), { t: 'dead' }, `${f.name}: for good`);
});

test('finding 1180: an ending there only because somebody died: shared with a friend on that same quest, not across', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'tg_job', 10); await journal(b, 'tg_job', 10);
  await kill(w, a);
  assert.equal(counted(b), true, 'both are on the job: the violent way out is theirs together');
});

test('finding 1180: a kill nobody has a story with is the whole party\'s', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'fg_kill', 10);
  await kill(w, a, 'thug');
  assert.deepEqual(fact(w, b), { t: 'dead' });
  assert.equal(counted(b, 'thug'), true);
});

test('finding 1180: an enemy who dies in the shared world is not the bystander\'s either', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'boss' } } }, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'fg_kill', 10); await journal(b, 'tg_job', 10);
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), deathNo: 1, killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'boss', hitters: [a.id] });
  await settle(400);
  assert.deepEqual(fact(w, a), { t: 'dead' });
  assert.equal(fact(w, b), undefined);
  assert.equal(counted(a), true);
  assert.equal(counted(b), false);
});

// Finding 2263 changed this case on purpose. It used to say that a death nobody fought is for everybody who saw it, whatever their story:
// so a creature or a fall took the giver from Brannoc for good, while Avis' own blow did not. Now the same is asked as at a friend's kill.
test('findings 1180 and 2263: a death nobody fought is for everybody who saw it, but not for whoever still needs the dead alive', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'boss' } } }, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  w.party(a, b);
  await journal(a, 'fg_kill', 10); await journal(b, 'tg_job', 10);
  await journal(c, 'tg_job', 10); await journal(c, 'fg_kill', 10); // another quest of Cyra's asks for this death
  await journal(d, 'tg_job', 10); await journal(d, 'tg_job', 100); // done with him
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), deathNo: 1, killedRecordId: 'boss' });
  await settle(400);
  assert.deepEqual([a, b, c, d].map((f) => counted(f)), [true, false, true, true]);
  assert.deepEqual([a, c, d].map((f) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]), Array(3).fill({ t: 'dead' }));
  assert.equal(w.server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X], undefined);
});

test('finding 1180: a kill no quest asked for: a body with a quest item is shared by friends on a quest together, not by strangers to each other\'s', async (t) => {
  const w = await groupWorld(t, {}, {}, { ...TABLES, 'content-table.json': { questItems: ['boss_key'], questCarriers: { boss: ['boss_key'] } },
    'phase-quests.json': { ...TABLES['phase-quests.json'], errand: { name: 'e', kind: 'side', stages: [10, 100], branches: [100] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  await journal(a, 'errand', 10); // no quest of Avis's wants him dead
  await journal(b, 'tg_job', 10);
  await journal(c, 'errand', 10); // the same errand: it may be for what he carries
  await kill(w, a);
  assert.equal(counted(b), false, 'Brannoc still works for him');
  assert.equal(counted(c), true, 'Cyra came for the same thing');
});

test('finding 1164: a murder nobody asked for: somebody a quest comes to later stays with a friend who has not begun it', async (t) => {
  const w = await groupWorld(t, {}, {}, { ...TABLES, 'story-kills.json': {}, 'story-talk.json': { boss: [['tg_job', 10, 99]] } }); // another gives the job
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  await journal(a, 'tg_job', 10);
  await journal(c, 'tg_job', 10); // on it together with the murderer: shared, as before
  await kill(w, a);
  assert.deepEqual([a, b, c].map((f) => counted(f)), [true, false, true]);
});

test('findings 1005 and 1286: a kill no quest asked for, of somebody a quest needs alive to begin: who stood by keeps them, whatever they carry', async (t) => {
  // The Udyrfrykte: Svenja asks for help only while it lives, and it carries the heart she wants. Both friends are on the main quest.
  const w = await groupWorld(t, {}, {}, { ...TABLES, 'story-talk.json': { boss: [['hall', 0, 0]] }, 'content-table.json': { questItems: ['boss_key'], questCarriers: { boss: ['boss_key'] } },
    'story-kills.json': { boss: [{ quest: 'hall', index: 40, from: 30, source: 't' }] },
    'phase-quests.json': { hall: { name: 'h', kind: 'side', stages: [10, 30, 40, 100], branches: [100] }, errand: { name: 'e', kind: 'side', stages: [10, 100], branches: [100] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'errand', 10);
  await journal(b, 'errand', 10);
  await kill(w, a);
  assert.equal(counted(a), true, 'Avis struck: it is dead for good, as in the original');
  assert.equal(counted(b), false, 'the quest can still begin for Brannoc');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'it lives in Brannoc\'s own story');
  assert.deepEqual(fact(w, a), { t: 'dead' });
});

// OT3-1063 finding 1240: findings 630, 693 and 1180 on one body. The thug's fight of the same fork runs on, so the first
// death is only noted, not written; the boss's own script stands him up again and Brannoc strikes this time.
test('finding 1240: who stood by at the first death and struck at the second has killed him for good', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'fg_kill', 10);
  await journal(b, 'tg_job', 10);
  w.blow(a, 50, 'boss');
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.blow(a, 51, 'thug');
  await until(() => w.server.forks.all()[0]?.actors.size === 2, 'the thug joined it');
  const sys = w.server.roster.inWorld().find((p) => p.system === true)!.id;
  const dies = (index: number, recordId: string, deathNo: number, hitters: Friend[]) => w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(index),
    vphase: w.server.forks.all()[0]!.phase, deathNo, killerPlayerId: sys, killedRecordId: recordId, hitters: hitters.map((h) => h.id) });
  dies(50, 'boss', 1, [a]);
  await until(() => counted(a), 'the first death');
  assert.equal(counted(b), false, 'not Brannoc\'s');
  assert.equal(w.server.forks.size, 1, 'the thug still fights');
  w.peer.sendEvent('ActorRevive', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase });
  await until(() => w.server.forks.all()[0]?.actors.get(X)?.state === 'live', 'his script stands him up');
  dies(50, 'boss', 2, [a, b]);
  await until(() => counted(b), 'the second death is Brannoc\'s too');
  dies(51, 'thug', 1, [a]);
  await until(() => w.server.forks.size === 0, 'the fight is over');
  assert.deepEqual(fact(w, b), { t: 'dead' });
  await w.walk(b, FAR);
  await settle(4500); // two sweeps
  assert.deepEqual(fact(w, b), { t: 'dead' }, 'for good: the kill counts for Brannoc');
});

for (const who of ['boss', 'thug'] as const) {
  test(`finding 1181: a friend a step behind keeps ${who === 'boss' ? 'whom they have still to meet' : 'the quarry their quest cannot count yet'}`, async (t) => {
    const w = await groupWorld(t, {}, {}, { ...TABLES,
      // the death writes hunt 90, but only for who is at 40 or later (the OnDeath script's own guard)
      'story-kills.json': { [who]: [{ quest: 'hunt', index: 90, from: 40, source: 't' }] },
      'story-talk.json': { boss: [['hunt', 40, 80], ['errand', 20, 29]] },
      'phase-quests.json': { hunt: { name: 'h', kind: 'side', stages: [10, 30, 40, 90], branches: [90] }, errand: { name: 'e', kind: 'side', stages: [10, 20, 100], branches: [100] } } });
    const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
    w.party(a, b, c, d);
    await journal(a, 'hunt', 40);
    await journal(c, 'hunt', 40); // as far as Avis
    await journal(b, 'hunt', 30); // a step behind (last: the others' 40 would have been credited)
    await journal(d, 'errand', 10); // another story, where the boss speaks at 20
    await kill(w, a, who);
    assert.equal(counted(a, who), true);
    assert.equal(counted(c, who), true, 'Cyra is as far as Avis');
    assert.equal(counted(b, who), false, 'Brannoc\'s quest is not there yet');
    assert.equal(counted(d, who), false, 'Dralas has still to meet the boss, and the thug\'s death would count for nothing once the hunt begins (finding 1286)');
    await w.walk(b, FAR);
    await until(() => fact(w, b) === undefined, 'he stands again in Brannoc\'s story');
    assert.deepEqual(fact(w, c), { t: 'dead' });
  });
}

test('finding 1619: the giant bull netch dies by one Fork: friends beside it keep theirs, and who is in step has the stage all the same', async (t) => {
  const w = await groupWorld(t, {}, {}, { ...TABLES,
    'story-kills.json': { netch: [{ quest: 'mad', index: 55, from: 10, by: 'fork', source: 's' }, { quest: 'mad', index: 60, from: 10, by: 'fork', source: 's' }] }, 'story-talk.json': {},
    'phase-quests.json': { mad: { name: 'm', kind: 'side', stages: [10, 40, 50, 55, 60, 70], branches: [55, 70], alternatives: [[55, 60]] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  w.party(a, b, c, d); // Dralas has not been to the shrine
  await journal(a, 'mad', 50);
  await journal(c, 'mad', 50); // in step, their Fork in the pack
  await journal(b, 'mad', 10); // has still to fetch the Fork
  await kill(w, a, 'netch');
  await journal(a, 'mad', 60);
  assert.equal(counted(a, 'netch'), true);
  assert.deepEqual([b, c, d].map((f) => counted(f, 'netch')), [false, false, false], 'no blow of theirs: their Fork would say 55, or nothing');
  const stage = (f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.['mad'];
  assert.deepEqual([stage(b), stage(c)], [10, 60], 'Cyra is brought along, Brannoc is not there yet');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'it floats again in Brannoc\'s story');
  await w.walk(d, FAR);
  await until(() => fact(w, d) === undefined, 'and in Dralas\'s');
  assert.deepEqual(fact(w, a), { t: 'dead' });
});

test('finding 1286: a friend whose own hunt has not begun finds the quarry there when it does', async (t) => {
  const w = await groupWorld(t, {}, {}, { ...TABLES,
    'story-kills.json': { thug: [{ quest: 'hunt', index: 90, from: 40, source: 't' }] }, 'story-talk.json': {},
    'phase-quests.json': { hunt: { name: 'h', kind: 'side', stages: [10, 30, 40, 90, 100], branches: [100] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'hunt', 40);
  await kill(w, a, 'thug');
  assert.equal(counted(a, 'thug'), true);
  assert.equal(counted(b, 'thug'), false, 'Brannoc only looked on, and has no such quest yet');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'the quarry stands again in Brannoc\'s own story');
  assert.deepEqual(fact(w, a), { t: 'dead' }, 'and stays dead in Avis\'s');
});

/** `f` loses the connection and is back at once, as a page reload is: the same character, a new session. */
async function reload(t: test.TestContext, w: GroupWorld, f: Friend): Promise<Friend> {
  f.c.close();
  await until(() => w.server.roster.get(f.id) === undefined, 'gone');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === CELL), 'back');
  const me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  assert.notEqual(me.id, f.id);
  const back = { ...f, c, id: me.id, me };
  w.awake(back);
  return back;
}
const falls = (w: GroupWorld, hitters: number[]) => w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1,
  killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'boss', hitters });

test('finding 569: who began the fight and reloaded in the middle of it has begun it still', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'fg_kill', 10);
  await journal(b, 'tg_job', 10);
  w.blow(b, 50, 'boss'); // Brannoc strikes him first, against their own quest
  await until(() => w.server.forks.size === 1, 'the fight started');
  const back = await reload(t, w, b);
  falls(w, [a.id]); // Brannoc's blow is long ago: the peer names Avis alone
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await w.walk(back, FAR);
  await settle(4500);
  assert.deepEqual(fact(w, back), { t: 'dead' }, 'he stood again for who had begun it');
});

test('finding 569: a blow struck before a reload is still theirs', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'fg_kill', 10);
  await journal(b, 'tg_job', 10);
  w.blow(a, 50, 'boss');
  await until(() => w.server.forks.size === 1, 'the fight started');
  const back = await reload(t, w, b);
  falls(w, [a.id, b.id]); // the peer names the session that struck
  await until(() => w.server.forks.size === 0, 'the fight is over');
  assert.equal(counted(back), true, 'they struck him: the kill is theirs too');
  await w.walk(back, FAR);
  await settle(4500);
  assert.deepEqual(fact(w, back), { t: 'dead' });
});

test('finding 569: two strangers struck him in the shared world, one of them reloaded: the kill is both\'s', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'boss' } } }, TABLES);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  const back = await reload(t, w, c);
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), deathNo: 1, killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'boss', hitters: [a.id, c.id] });
  await settle(400);
  assert.equal(counted(a), true);
  assert.equal(counted(back), true, 'their blow was forgotten');
});

for (const strikes of [false, true]) {
  test(`findings 569 and 1360: a friend whose script had sent him for a walk ${strikes ? 'and who struck him first has begun the fight' : 'has begun no fight'}`, async (t) => {
    const w = await groupWorld(t, {}, {}, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await journal(a, 'fg_kill', 10);
    await journal(b, 'tg_job', 10);
    assert.equal(w.server.world.onWalkOrder!(b.me, CELL, X), 'forked', 'Brannoc\'s script gives him a leg');
    let back = b;
    if (strikes) { w.blow(b, 50, 'boss'); await settle(200); back = await reload(t, w, b); }
    falls(w, [a.id]);
    await until(() => w.server.forks.size === 0, 'he fell');
    await settle(200);
    assert.deepEqual(fact(w, a), { t: 'dead' }, 'Avis killed him');
    if (!strikes) assert.equal(counted(b), false, 'Brannoc had no part in it');
    await w.walk(back, FAR);
    await settle(4500);
    assert.deepEqual(fact(w, back), strikes ? { t: 'dead' } : undefined);
  });
}
