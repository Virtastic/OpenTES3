// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: TEN STRANGERS OF DIFFERENT RANKS AT ONE STEWARD, at the same time. One steals under the steward's eyes and is
// attacked, strikes back and kills; one kills them to take the place; one is thrown out and makes amends; one is made head.
// What does the next one find? A real server, the peer scripted. Findings 1615 and 1616 are the two fights here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend } from './partygroup';

const X = 'c:50:1', REF = contentRef(50), GUILD = 'fighters guild';
const TABLES = {
  'story-kills.json': {}, 'story-talk.json': { steward: [['fg_job', 0, 99]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { fg_job: { name: 'j', kind: 'faction', stages: [10, 100], branches: [100] } },
};

test('ten strangers of different ranks at one steward: a thief\'s fight, a kill for the place, an expulsion and a new head change nothing for the next', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [CELL]: { 'c:50:0': { id: 'steward' } } }, TABLES);
  const us: Friend[] = [];
  for (let i = 0; i < 10; i++) us.push(await w.join(`Guildmate${String.fromCharCode(65 + i)}`));
  const [thief, rival, outcast, head] = us as [Friend, Friend, Friend, Friend], next = us[9]!;
  const world = w.server.world, facts = (f: Friend) => world.viewerFacts?.(f.charId, CELL)?.[X];
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId) as unknown as { factions?: Record<string, { rank: number; reputation?: number; expelled?: boolean }>; bounty?: number };
  const stand = (f: Friend, rank: number, expelled = false): void => f.c.sendEvent('FactionUpdate', { factionId: GUILD, rank, reputation: rank * 5, expelled });
  const talk = async (f: Friend): Promise<{ granted?: boolean; reason?: string }> => {
    const had = eventsOf(f.c, 'DialogueLockResult').length;
    f.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want: true, rid: 'steward' });
    await until(() => eventsOf(f.c, 'DialogueLockResult').length > had, `${f.name} is answered`);
    return eventsOf(f.c, 'DialogueLockResult')[had]!;
  };
  const bye = (f: Friend): void => f.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want: false });
  w.peer.sendEvent('ActorDisposition', { ref: REF, cellKey: CELL, epoch: w.epoch, disposition: 50, ai: { fight: 30, flee: 10, alarm: 100 } });

  // Everybody joins at once and is promoted, each to another rank; all ten talk to the one steward at the same time.
  us.forEach((f, i) => stand(f, 1 + (i % 9)));
  await until(() => us.every((f, i) => doc(f).factions?.[GUILD]?.rank === 1 + (i % 9)), 'ten ranks');
  assert.deepEqual((await Promise.all(us.map(talk))).map((a) => a.granted), us.map(() => true), 'ten talks at once');
  us.forEach(bye);

  // One steals under the steward's eyes: the witness attacks them, in the world everybody shares.
  thief.c.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: 0, combat: thief.id, crime: true });
  await until(() => w.peer.inbox.events.some((e) => e.name === 'ActorAI' && (e.value as Record<string, unknown>)['combat'] === thief.id), 'the peer is told');
  w.peer.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: w.epoch, combat: thief.id });
  await until(() => world.combatTargetOf(X) === thief.id, 'the fight');
  assert.deepEqual(await talk(thief), { ...(await talk(thief)), granted: false, reason: 'busy_combat' }, 'not with the one they fight');
  assert.deepEqual((await Promise.all(us.slice(1).map(talk))).map((a) => a.granted), us.slice(1).map(() => true), 'the other nine are served');
  us.slice(1).forEach(bye);

  // The thief, or a creature of theirs, strikes back: a private fight, and no assault (they were attacked).
  w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref: REF, recordId: 'steward', playerId: thief.id, hp: { c: 70, b: 100 }, fought: 'self' });
  await until(() => facts(thief)?.t === 'forked', 'the private fight');
  const mine = world.variants.get(CELL, X, w.server.phases.keyOf(thief.charId, CELL)!) as unknown as Record<string, unknown>;
  assert.equal(mine['struck'], thief.id);
  assert.equal(mine['fought'], 'self', 'and the copy knows it for as long as it lives');
  assert.notEqual(mine['crime'], true, 'finding 1615: who strikes back has not begun it');
  // Somebody else begins one in peace, to take the place: that is an assault, in a world of its own.
  w.blow(rival, 50, 'steward');
  await until(() => facts(rival)?.t === 'forked', 'the second fight');
  const other = world.variants.get(CELL, X, w.server.phases.keyOf(rival.charId, CELL)!) as unknown as Record<string, unknown>;
  assert.equal(other['crime'], true, 'and this one has');
  w.peer.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: w.epoch, combat: false });
  for (const f of [thief, rival]) {
    w.copyDies(w.server.phases.keyOf(f.charId, CELL)!, 50, f, 'steward');
    await until(() => facts(f)?.t === 'dead', `dead for ${f.name}`);
  }

  // One is thrown out, one is made head.
  stand(outcast, 3, true); stand(head, 9);
  await until(() => doc(outcast).factions?.[GUILD]?.expelled === true && doc(head).factions?.[GUILD]?.rank === 9, 'out, and the head');
  assert.equal((await talk(outcast)).granted, true, 'who was thrown out can come and make amends');
  stand(outcast, 3, false);
  await until(() => doc(outcast).factions?.[GUILD]?.expelled !== true, 'taken back');
  bye(outcast);

  // The next one: the steward stands there, talks, and everybody else has the rank they had.
  await settle(2500); // a sweep
  for (const f of us.slice(2)) {
    assert.equal(facts(f), undefined, `${f.name}: the steward everybody shares`);
    assert.equal((await talk(f)).granted, true, f.name); bye(f);
  }
  assert.equal((world as unknown as { cells: { getCached(c: string): { actorDeaths?: Record<string, unknown> } | undefined } }).cells.getCached(CELL)?.actorDeaths?.[X], undefined, 'no body for anybody else');
  assert.equal(eventsOf(next.c, 'WorldKillCount').length, 0, 'no kill of the next one\'s');
  us.forEach((f, i) => { if (f !== head) assert.equal(doc(f).factions?.[GUILD]?.rank, f === outcast ? 3 : 1 + (i % 9), `${f.name}'s rank`); });
  assert.equal(us.filter((f) => (doc(f).bounty ?? 0) > 0).length, 0, 'nobody pays for another\'s crime');
});
