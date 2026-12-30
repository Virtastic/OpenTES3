// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3563: a character who has as many followers' packs on record as fit (followerpack.ts MAX_FOLLOWER_PACKS) looks
// into one more. The holder's answer found no room, the look was played again, asked again, and so on without an end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FOLLOWER_PACKS, type FollowerPack } from '../src/phase/followerpack';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }];
const ref = contentRef(60);
/** Another companion's pack: only looked into, or with something of the player's in it. */
const pack = (given: boolean): FollowerPack => ({ home: CELL, stateSeq: given ? 2 : 1, gold: 0, goldOrigin: 0,
  items: [{ id: 'iron_cuirass', n: 1 }, ...(given ? [{ id: 'potion_heal', n: 1 }] : [])], origin: [{ id: 'iron_cuirass', n: 1 }] });
const key = (i: number): string => `c:${1000 + i}:1`;

let asks = 0;
function answerSeeds(w: GroupWorld): void {
  asks = 0;
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      if (e.name !== 'ContainerSeedAsk') continue;
      const v = e.value as Body;
      asks++;
      w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}), contents: GEAR, gold: 0 });
    }
  });
}
const packs = (w: GroupWorld, f: Friend): Record<string, FollowerPack> => w.server.playerStore.getCached(f.charId)?.followerPacks ?? {};
/** Avis has the companion with them and every place for a pack taken; `plain`: which of those were only looked into. */
async function full(w: GroupWorld, plain: number[], waits?: number, shares?: number): Promise<Friend> {
  answerSeeds(w);
  const a = await w.join('Avis');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  w.server.playerStore.update(a.charId, (d) => {
    d.followerPacks = Object.fromEntries(Array.from({ length: MAX_FOLLOWER_PACKS }, (_, i) => [key(i), pack(!plain.includes(i))]));
    if (waits !== undefined) ((d.facts ??= {})[CELL] ??= {})[key(waits)] = { t: 'moved', cell: 'Some Hall', pos: [0, 0, 0], rot: [0, 0, 0] };
    if (shares !== undefined) ((d.memberVars ??= {})['Some Hall'] ??= {})[key(shares)] = { companion: 1 };
  });
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR, gold: 0 });
  await until(() => asks > 0, 'the holder is asked');
  await settle(700);
  return a;
}

test('OT3-3563: no room for one more pack: the holder is asked once for a look, and nothing given to another is lost', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await full(w, []);
  assert.equal(asks, 1, 'one look, one question');
  assert.equal(Object.keys(packs(w, a)).length, MAX_FOLLOWER_PACKS);
  assert.equal(packs(w, a)[X], undefined);
  a.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId: 1, op: 'take', itemId: 'iron_cuirass', n: 1 });
  const said = (await a.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === 1, 6000)).value as Body;
  assert.deepEqual([said['ok'], said['reason']], [false, 'nostate']);
  await settle(300);
  assert.equal(asks, 1);
});

test('OT3-3563: a pack that was only looked into makes room, not that of one who waits or shares his things at home, and the window fills', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await full(w, [3, 4, 5, 9], 3, 4); // 3 was told to wait elsewhere, 4 is at home and still shares: no walk, their row alone finds their pack
  assert.equal(asks, 1);
  const st = a.c.inbox.events.find((e) => e.name === 'ContainerState')?.value as { items: { id: string; n: number }[] } | undefined;
  assert.deepEqual(st?.items.map((i) => [i.id, i.n]), [['iron_cuirass', 1]]);
  const now = packs(w, a);
  assert.deepEqual([3, 4, 5, 9].map((i) => key(i) in now), [true, true, false, true]);
  assert.deepEqual([X in now, Object.keys(now).length], [true, MAX_FOLLOWER_PACKS]);
});
