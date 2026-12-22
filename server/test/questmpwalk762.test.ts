// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 762: AN NPC A QUEST HAD ALREADY TOUCHED COULD NOT WALK WITH ITS PLAYER AS THEIR OWN. An
// escort (phase/escort.ts) was started only for an NPC the character's quests had done nothing to, or had
// moved to another cell. Falura Llervu is brought in, given a shirt and then told to follow; Calvus is
// paid and follows in one line; Itermerel and Tenyeminwe are brought in. The order fell back to the one
// NPC everybody shares: the first player had it, the next one was told it follows somebody else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';
import { layersOf } from '../src/phase/layers';

const NPC = 60, NEXT = '0,1';
const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1 } } };
const PLACE = { x: 4300, y: 4310, z: 10 };
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
type Effect = 'on' | 'gift' | 'place';
const script = '@dialogue:falura llervu';

const start = async (t: test.TestContext, hidden: boolean): Promise<World> => {
  const w = await questWorld(t, { [NPC]: 'falura llervu' }, { tables: HOMES });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  if (hidden) (doc.enabled ??= {})[K(NPC)] = false; // her own Startup hid her
  return w;
};
const quest = async (p: Who, ...effects: Effect[]): Promise<void> => {
  for (const e of effects) {
    if (e === 'on') p.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: true, script });
    else p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, script, ...(e === 'gift' ? { kind: 'additem', args: { item: 'exquisite_shirt_01', count: 1 } } : { kind: 'move', args: { ...PLACE, rotZ: 0 } }) });
  }
  await settle(300);
};
const say = async (p: Who, follow: number | false): Promise<void> => {
  p.c.sendEvent('DialogueLock', { ref: R(NPC), cellKey: CELL, want: true });
  await settle(150);
  p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(NPC), ...(follow === false ? {} : { follow }) });
  await settle(250);
  p.c.sendEvent('DialogueLock', { ref: R(NPC), cellKey: CELL, want: false });
  await settle(100);
};
const kinds = (w: World, p: Who): string[] => layersOf(w.fact(p, NPC)).map((l) => l.t);
const row = (w: World, p: Who): Body | undefined => {
  const phase = w.server.world.playerPhaseKey?.(p.charId, CELL);
  return ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).find((v) => v['ref'] === K(NPC) && v['phase'] === phase);
};

for (const [name, hidden, effects] of [
  ['brought in by the quest (Itermerel)', true, ['on']],
  ['given a present (Calvus)', false, ['gift']],
  ['set down by the quest in the same place', false, ['place']],
  ['brought in, dressed and set down (Falura Llervu)', true, ['on', 'gift', 'place']],
] as [string, boolean, Effect[]][]) {
  test(`two strangers each walk with their own: ${name}`, async (t) => {
    const w = await start(t, hidden);
    const a = await w.join('Ada'), b = await w.join('Bo');
    await quest(a, ...effects); await quest(b, ...effects);
    const before = w.fact(a, NPC);
    await say(a, a.id); await say(b, b.id);
    assert.deepEqual([...evs(a.c, 'ScriptOrderRefused'), ...evs(b.c, 'ScriptOrderRefused')], []);
    assert.equal(w.server.escorts.size, 2, 'each has the NPC of their own quest beside them');
    await w.reread();
    assert.deepEqual([row(w, a)?.['follow'], row(w, b)?.['follow']], [a.id, b.id]);
    if (effects.includes('gift')) assert.deepEqual(row(w, a)?.['inv'], { exquisite_shirt_01: 1 }, 'and it carries the present');
    if (effects.includes('place')) assert.equal((row(w, a)?.['pose'] as Body | undefined)?.['x'], PLACE.x, 'and sets out from where the quest put it');
    await say(a, false);
    assert.equal(w.server.escorts.size, 1, 'the other one walks on');
    assert.deepEqual(w.fact(a, NPC), before, 'what the quest had done to it is still so');
  });
}

test('it goes through a door with what it was given, and waits there; a relog beside it finds it so', async (t) => {
  const w = await start(t, true);
  const a = await w.join('Ada');
  await quest(a, 'on', 'gift');
  await say(a, a.id);
  const phase = w.server.world.playerPhaseKey?.(a.charId, CELL);
  a.c.sendCellChange(NEXT, 4096, 8300, 0);
  w.peer.sendEvent('ActorCellChange', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase, toCellKey: NEXT, x: 4096, y: 8300, z: 0, rotZ: 0 });
  await settle(400);
  assert.deepEqual(kinds(w, a), ['invDelta', 'enabled', 'moved']);
  a.c.close();
  await settle(400);
  const again = await w.join('Ada', true);
  again.c.sendCellChange(NEXT, 4096, 8300, 0);
  const state = (await again.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === NEXT)).value as Record<string, Record<string, unknown>>;
  assert.ok(state['foreign']?.[K(NPC)], 'it stands where it was left');
  assert.deepEqual(state['invDeltas']?.[K(NPC)], { exquisite_shirt_01: 1 });
  await again.c.waitUntil(() => w.server.escorts.size === 1, 'and walks on with its player');
});

test('it waits for a player who logs out where they set out', async (t) => {
  const w = await start(t, true);
  const a = await w.join('Ada');
  await quest(a, 'on', 'gift');
  await say(a, a.id);
  assert.equal(w.server.escorts.size, 1);
  a.c.close();
  await settle(2500);
  assert.equal(w.server.escorts.size, 0);
  const again = await w.join('Ada', true);
  await again.c.waitUntil(() => w.server.escorts.size === 1, 'it follows again');
  assert.deepEqual(kinds(w, again), ['invDelta', 'enabled', 'forked']);
});

test('a party leader whose own game does not have the NPC sees the friend\'s, and is left with nothing of it', async (t) => {
  const w = await start(t, true);
  const lead = await w.join('Lena'), a = await w.join('Ada');
  lead.c.sendCellChange('5,5', 45000, 45000, 0);
  await settle(200);
  await quest(a, 'on');
  await say(a, a.id);
  await w.party(lead, a);
  lead.c.sendCellChange(CELL, 4096, 4096, 0);
  await settle(500);
  await w.reread();
  assert.ok(row(w, lead), 'the copy stands in the world the party sees');
  assert.equal(row(w, lead)?.['follow'], a.id);
  w.server.social.partyLeave(w.server.roster.get(a.id)!.accountKey);
  lead.c.sendCellChange('5,5', 45000, 45000, 0); // they part (finding 683: not taken away under their eyes)
  await settle(2500);
  assert.equal(w.fact(lead, NPC), undefined);
  assert.deepEqual(kinds(w, a), ['enabled', 'forked'], 'the friend still walks with it');
});
