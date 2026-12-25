// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1868: WHO SAW A CRIME, AND WHO WAS SENT BY A QUEST'S LINE. Both reach the simulator as "this one fights me" with `crime` (the word
// that needs no talk). Only the page knows which it was; its `seen` has to arrive, and nobody else may set it. On the real server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, until, eventsOf, contentRef, GROUP_CELL as CELL, type Body } from './partygroup';

test('finding 1868: the simulator hears whether they saw a crime; an old page and a fight told again say nothing of it', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } });
  const a = await w.join('Thief');
  const claim = async (index: number, extra: Body): Promise<Body> => {
    a.c.sendEvent('ActorAI', { ref: contentRef(index), cellKey: CELL, epoch: 0, combat: a.id, crime: true, ...extra });
    const of = (): Body | undefined => eventsOf(w.peer, 'ActorAI').find((e) => (e['ref'] as ReturnType<typeof contentRef>).__refnum.index === index && e['combat'] === a.id);
    await until(() => of() !== undefined, `the claim about ${index}`);
    return of()!;
  };
  const saw = await claim(50, { seen: true, paidBefore: 7 });
  assert.equal(saw['seen'], true, 'a witness');
  assert.equal(saw['paidBefore'], undefined, 'the simulator\'s own note is not the page\'s to write');
  assert.equal((await claim(51, { seen: true, pursue: true }))['seen'], true, 'a guard on the way to arrest them');
  assert.equal((await claim(52, { seen: false }))['seen'], false, 'sent by a quest\'s line');
  assert.equal('seen' in await claim(53, {}), false, 'an older page: as before');
  assert.equal('seen' in await claim(54, { seen: 'yes' }), false, 'no other word');

  // The simulator restarts while they owe a fine: the fight is told again, without a word of why it began.
  a.c.sendEvent('CrimeUpdate', { bounty: 100, base: 0, kind: 'theft', oseq: 1 });
  w.peer.sendEvent('ActorAI', { ref: contentRef(52), cellKey: CELL, epoch: w.epoch, combat: a.id });
  await until(() => a.me.bounty === 100 && w.server.world.combatTargetOf('c:52:1') === a.id, 'wanted, and in a fight');
  const again = (w.server.world as unknown as { fightClaim(key: string): Body | undefined }).fightClaim('c:52:1');
  assert.deepEqual(again, { combat: a.id, again: true, crime: true });
});
