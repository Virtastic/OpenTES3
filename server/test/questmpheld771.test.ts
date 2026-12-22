// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 771: TWO OPPONENTS, ONE IS DEAD, AND THE PLAYER IS GONE BEFORE THE OTHER IS. The death is written
// when the private fight ends (fork.ts), and the fight ended without them: whoever they had killed, with the kill
// counted, stood there again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { factDelta } from '../src/phase/facts';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const FIRST = 80, SECOND = 81;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const start = (t: test.TestContext, more: { dataDir?: string; peerName?: string } = {}): Promise<World> => questWorld(t, { [FIRST]: 'thug', [SECOND]: 'boss' }, more);

/** `p` strikes both and kills the first. */
async function killFirst(w: World, p: Who): Promise<void> {
  assert.equal(await w.blow(p, FIRST), 'forked');
  assert.equal(await w.blow(p, SECOND), 'forked');
  const phase = w.server.world.avatarPhaseKey(w.server.roster.get(p.id)!, CELL)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(FIRST), cellKey: CELL, epoch: w.epoch, vphase: phase, by: p.id });
  await settle(100);
  w.peer.sendEvent('ActorDeath', { ref: R(FIRST), cellKey: CELL, epoch: w.epoch, vphase: phase, deathNo: 1, killedRecordId: 'thug', killerPlayerId: p.id, hitters: [p.id] });
  await p.c.waitUntil(() => tally(w, p) === 1, 'the kill is counted');
  assert.equal(w.fact(p, SECOND)?.t, 'forked', 'the other still fights');
}
const tally = (w: World, p: Who): number | undefined => (w.server.playerStore.getCached(p.charId) as { kills?: Record<string, number> } | undefined)?.kills?.['thug'];
/** What their screen is told of the first when they load the cell. */
const lies = (p: Who): boolean => {
  const s = evs(p.c, 'WorldCellState').filter((b) => b['cellKey'] === CELL).at(-1) as Body;
  return ((s['deaths'] ?? []) as string[]).includes(K(FIRST)) || ((s['disabled'] ?? []) as string[]).includes(K(FIRST));
};

test('finding 771: they log out: he is dead when they come back, and the other one stands', async (t) => {
  const w = await start(t);
  const a = await w.join('Ada');
  await killFirst(w, a);
  a.c.close();
  await settle(5000); // two passes: the fight is dropped
  const back = await w.join('Ada', true);
  await settle(2500);
  assert.equal(tally(w, back), 1);
  assert.equal(w.fact(back, FIRST)?.t, 'dead');
  assert.equal(w.fact(back, SECOND), undefined);
  assert.equal(lies(back), true, 'and their screen is told');
});

test('finding 771: the server restarts: he is dead when they come back', async (t) => {
  const w = await start(t);
  const a = await w.join('Ada');
  await killFirst(w, a);
  a.c.close(); w.peer.close();
  await w.close();
  const w2 = await start(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
  const back = await w2.join('Ada', true);
  await settle(2500);
  assert.equal(tally(w2, back), 1);
  assert.equal(w2.fact(back, FIRST)?.t, 'dead');
  assert.equal(w2.fact(back, SECOND), undefined);
  assert.equal(lies(back), true, 'and their screen is told');
});

test('finding 771: they are gone, a friend fights on and kills the other: each has the deaths they were there for', async (t) => {
  const w = await start(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(b, a); // Bo leads: his world goes on without Ada
  await killFirst(w, a);
  a.c.close();
  await settle(3000);
  const phase = w.server.world.avatarPhaseKey(w.server.roster.get(b.id)!, CELL)!;
  w.peer.sendEvent('ActorDeath', { ref: R(SECOND), cellKey: CELL, epoch: w.epoch, vphase: phase, deathNo: 2, killedRecordId: 'boss', killerPlayerId: b.id, hitters: [b.id] });
  await b.c.waitUntil(() => w.fact(b, SECOND)?.t === 'dead', 'the end of the fight');
  assert.equal(w.fact(b, FIRST)?.t, 'dead');
  await settle(1000);
  const back = await w.join('Ada', true);
  await settle(2500);
  assert.equal(w.fact(back, FIRST)?.t, 'dead', 'Ada killed the first');
  assert.equal(w.fact(back, SECOND), undefined, 'and not the second');
});

test('finding 772: a fight the restart ended is off their record as they come in: the NPC does what they are told at once', async (t) => {
  const w = await start(t);
  const a = await w.join('Ada');
  assert.equal(await w.blow(a, FIRST), 'forked');
  a.c.close(); w.peer.close();
  await w.close();
  const w2 = await start(t, { dataDir: w.dataDir, peerName: 'simpeer-second' });
  const back = await w2.join('Ada', true);
  w2.server.roster.get(back.id)!.inChargen = false; // a test character is never through its creation
  const ref = R(FIRST);
  back.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
  await settle(60);
  back.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref, follow: back.id });
  await settle(3000);
  const rows = ((await w2.reread())!['variants'] as Body[] | undefined) ?? [];
  assert.equal(rows.find((v) => v['ref'] === K(FIRST))?.['follow'], back.id);
});

test('finding 771: a friend who comes to them while the other still fights does not see the dead one standing', async (t) => {
  const w = await start(t);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await killFirst(w, a);
  const told = (p: Who, enabled: boolean): number => evs(p.c, 'ObjectEnabled').filter((e) => e['enabled'] === enabled
    && (e['ref'] as { __refnum?: { index: number } }).__refnum?.index === FIRST).length;
  await w.party(a, b); // Ada leads: Bo stands in her world
  await b.c.waitUntil(() => told(b, false) === 1, 'the dead one is taken off his screen');
  assert.equal(told(a, false), 0, 'she sees the body lie where it fell');
  assert.equal(w.fact(b, FIRST), undefined, 'it is not his kill');
});

test('finding 771 pure: only who was not in that fight has the fallen one taken away', () => {
  const base = { dead: false }, fell = { t: 'forked', id: 'x', fell: true } as const;
  const off = [{ name: 'ObjectEnabled', enabled: false }];
  assert.deepEqual(factDelta(CELL, base, undefined, fell).events, off);
  assert.deepEqual(factDelta(CELL, base, { t: 'forked', id: 'other' }, fell).events, off, 'their own fight with him is another');
  assert.deepEqual(factDelta(CELL, base, { t: 'forked', id: 'x' }, fell).events, [], 'the copy fell on their screen');
  assert.deepEqual(factDelta(CELL, base, fell, { t: 'dead' }).events, []);
  assert.deepEqual(factDelta(CELL, base, fell, undefined).events, [{ name: 'ObjectEnabled', enabled: true, revive: true }], 'back in their own world he stands');
});
