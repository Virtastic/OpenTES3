// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: A PARTY OF THREE, AND ONE OF THEM STEALS. A shopkeeper sees it and attacks, a guard sets out; the thief strikes back, is arrested,
// pays, steals again and kills. What do the other two meet meanwhile, and a stranger beside them? The real server, the simulator scripted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend } from './partygroup';

const SHOP = 50, X = 'c:50:1', GUARD = 300, GUILD = 'fighters guild';
const TABLES = {
  'story-kills.json': {}, 'story-talk.json': {},
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { fg_job: { name: 'j', kind: 'faction', stages: [10, 100], branches: [100] } },
};

test('one of a party of three steals, fights, pays, steals again and kills: the other two owe nothing and are served all the while', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [CELL]: { 'c:50:0': { id: 'shopkeeper' } } }, TABLES);
  const a = await w.join('Thief'), b = await w.join('Friend'), c = await w.join('Third'), d = await w.join('Stranger');
  const others = [b, c, d], all = [a, ...others], world = w.server.world;
  w.party(a, b, c);
  for (const f of all) f.c.sendEvent('FactionUpdate', { factionId: GUILD, rank: 1, reputation: 5, expelled: false });
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId) as { bounty?: number; factions?: Record<string, { expelled?: boolean }> } | undefined;
  await until(() => all.every((f) => doc(f)?.factions?.[GUILD] !== undefined), 'four of one guild');
  const facts = (f: Friend) => world.viewerFacts?.(f.charId, CELL)?.[X]?.t;
  const phase = (f: Friend): string | undefined => w.server.phases.keyOf(f.charId, CELL);
  const talk = async (f: Friend, index: number): Promise<Body> => {
    const had = eventsOf(f.c, 'DialogueLockResult').length;
    f.c.sendEvent('DialogueLock', { ref: contentRef(index), cellKey: CELL, want: true, rid: index === SHOP ? 'shopkeeper' : 'guard' });
    await until(() => eventsOf(f.c, 'DialogueLockResult').length > had, `${f.name} is answered`);
    const got = eventsOf(f.c, 'DialogueLockResult')[had]!;
    if (got['granted'] === true) f.c.sendEvent('DialogueLock', { ref: contentRef(index), cellKey: CELL, want: false });
    return got;
  };
  const quiet = async (when: string): Promise<void> => {
    await settle(300);
    for (const f of others) {
      for (const e of ['PlayerCrime', 'PlayerArrest', 'CrimeUpdate']) assert.equal(eventsOf(f.c, e).length, 0, `${when}: ${f.name} gets a ${e}`);
      assert.equal(doc(f)?.bounty ?? 0, 0, `${when}: ${f.name} owes nothing`);
      assert.notEqual(doc(f)?.factions?.[GUILD]?.expelled, true, `${when}: ${f.name} stays in the guild`);
      assert.equal((await talk(f, GUARD))['granted'], true, `${when}: the guard answers ${f.name}`);
    }
  };
  const claim = (index: number, extra: Body = {}): void => a.c.sendEvent('ActorAI', { ref: contentRef(index), cellKey: CELL, epoch: 0, combat: a.id, crime: true, seen: true, ...extra });
  const says = (body: Body): void => w.peer.sendEvent('ActorAI', { ref: contentRef(SHOP), cellKey: CELL, epoch: w.epoch, ...body });

  // The theft: the shopkeeper goes for the thief, the guard sets out.
  a.c.sendEvent('CrimeUpdate', { bounty: 100, base: 0, kind: 'theft', oseq: 1 });
  claim(SHOP); claim(GUARD, { pursue: true });
  await until(() => eventsOf(w.peer, 'ActorAI').filter((e) => e['combat'] === a.id).length === 2, 'the simulator hears of both');
  says({ combat: a.id });
  w.peer.sendEvent('ActorDisposition', { ref: contentRef(GUARD), cellKey: CELL, epoch: w.epoch, ap: { t: 0, ch: a.id } });
  await until(() => world.combatTargetOf(X) === a.id && doc(a)?.bounty === 100, 'wanted, and in a fight');
  assert.equal((await talk(a, SHOP))['reason'], 'busy_combat', 'not with the one they rob');
  for (const f of others) assert.equal((await talk(f, SHOP))['granted'], true, `the shop is open for ${f.name}`);
  await quiet('the theft');

  // The thief strikes back: a private fight, and the friends beside them are in it. The stranger is not.
  w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref: contentRef(SHOP), recordId: 'shopkeeper', playerId: a.id, hp: { c: 70, b: 100 }, fought: 'self' });
  await until(() => [a, b, c].every((f) => facts(f) === 'forked'), 'the three see one fight');
  assert.equal(facts(d), undefined, 'the stranger has the shopkeeper everybody shares');
  const K = phase(a)!;
  assert.deepEqual([phase(b), phase(c)], [K, K]);
  const foe = (): number | undefined => (world.variants.get(CELL, X, K) as unknown as { foe?: number } | undefined)?.foe;
  says({ combat: a.id, vphase: K }); says({ combat: false });
  await until(() => foe() === a.id && world.combatTargetOf(X) === undefined, 'their copy fights the thief, the shared one is at peace');
  for (const f of others) assert.equal((await talk(f, SHOP))['granted'], true, `the shop is still open for ${f.name}`);
  assert.equal((await talk(a, SHOP))['reason'], 'busy_combat');
  await quiet('the fight');

  // The arrest and the fine are the thief's; then the copy is at peace and serves all three.
  w.peer.sendEvent('PlayerArrest', { id: a.id, guard: contentRef(GUARD) });
  await a.c.waitEvent('PlayerArrest');
  a.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  await w.peer.waitEvent('CrimeCleared');
  says({ combat: false, vphase: K });
  await until(() => foe() === undefined, 'the copy calms down');
  for (const f of all) assert.equal((await talk(f, SHOP))['granted'], true, `after the fine, the shop for ${f.name}`);
  await quiet('the fine');
  assert.equal(eventsOf(w.peer, 'CrimeCleared').length, 0, 'one fine, one word of it');

  // A second theft before the same one, and the thief kills them: a murder, the thief's alone.
  a.c.sendEvent('CrimeUpdate', { bounty: 50, base: 0, kind: 'theft', oseq: 3 });
  await until(() => doc(a)?.bounty === 50, 'wanted again');
  w.peer.inbox.events.length = 0;
  claim(SHOP);
  await until(() => eventsOf(w.peer, 'ActorAI').some((e) => e['combat'] === a.id), 'the simulator hears of it');
  assert.equal(eventsOf(w.peer, 'ActorAI').find((e) => e['combat'] === a.id)!['vphase'], K, 'the one in their world saw it, not the one everybody shares');
  says({ combat: a.id, vphase: K });
  w.copyDies(K, SHOP, a, 'shopkeeper');
  w.peer.sendEvent('PlayerCrime', { id: a.id, bounty: 1000, kind: 'murder', faction: GUILD });
  await until(() => [a, b, c].every((f) => facts(f) === 'dead') && doc(a)?.bounty === 1050, 'dead for the three who were there, and 1000 more');
  await settle(2500); // a sweep
  assert.equal(facts(d), undefined);
  assert.equal((await talk(d, SHOP))['granted'], true, 'the stranger is served');
  await quiet('the murder');

  // The thief leaves the town and the game; the two go on.
  await w.walk(a, '30,30');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.id === a.id), 'gone');
  await settle(2500);
  await quiet('afterwards');
  assert.deepEqual([facts(b), facts(c)], ['dead', 'dead'], 'who was there keeps what they saw');
});
