// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2550: AN ENEMY NOBODY SAW, AFTER THE PARTY. Who came for two friends stays with both when they part (finding 2170), and so both
// carry the tag he stands under on the simulator. The next one a script sent to the first of them stood under the same tag: he could meet the other,
// on whose screen he is not. Real server, a scripted simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, evs, questWorld, settle, type Body } from './questmpworld';

type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
let temp = 0;
const at = (recordId: string) => ({ recordId, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true });
const ask = async (p: Who, recordId: string): Promise<void> => { p.c.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId: ++temp }); await settle(120); };
/** The simulator places what it was last asked for, under the tag it was told. */
const stands = async (w: World, recordId: string, own?: { forId?: number; phases?: string[] }): Promise<{ net: number; tag: string }> => {
  const tempId = 1000 + ++temp, asked = evs(w.peer, 'QuestSpawn').filter((e) => e['recordId'] === recordId).at(-1);
  w.peer.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId, ...(own ?? { forId: asked!['forId'] as number }) });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  await settle(150);
  return { net, tag: String(asked?.['phase']) };
};
const until = async (pred: () => boolean, what: string, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!pred()) { assert.ok(Date.now() < end, what); await settle(25); }
};
/** Every tag this player's avatar carries on the simulator: it meets whoever stands under one of them. */
const tags = (w: World, p: Who): string[] => [evs(w.peer, 'AvatarOwn').filter((e) => e['id'] === p.id).at(-1)?.['own'] ?? []].flat().filter((k) => k !== '') as string[];
const sees = (p: Who, net: number): boolean => evs(p.c, 'ObjectPlace').some((e) => e['netId'] === net);
const parts = async (w: World, p: Who): Promise<void> => {
  const me = w.server.roster.inWorld().find((o) => o.id === p.id)!;
  assert.equal(w.server.social.partyLeave(me.accountKey), 'ok');
  await until(() => w.server.partyPhase.worldOf(me, CELL) === p.charId, 'in their own world');
  await settle(2500); // a pass of the server
};

for (const how of ['he came for both', 'he came for the friend alone, in the leader\'s world'] as const) test(`2550: ${how}; after the party the leader's next enemy is the leader's alone`, async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  if (how === 'he came for both') await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  const first = await stands(w, 'twin_uni');
  await parts(w, b);
  assert.deepEqual(tags(w, b), [first.tag], 'Bo keeps him, and can be met by him');

  await ask(a, 'wolf');
  const wolf = await stands(w, 'wolf');
  await settle(300);
  assert.deepEqual([sees(a, wolf.net), sees(b, wolf.net)], [true, false], 'the wolf is on Ada\'s screen only');
  assert.equal(tags(w, a).includes(wolf.tag), true, 'and meets her');
  assert.equal(tags(w, b).includes(wolf.tag), false, 'and not Bo, who does not see it');

  // What the wolf calls up is Ada's as well, and a second enemy of hers stands beside the wolf under one tag.
  const imp = await stands(w, 'imp', { phases: [wolf.tag] });
  await settle(300);
  assert.deepEqual([sees(a, imp.net), sees(b, imp.net)], [true, false]);
  await ask(a, 'bear');
  assert.equal((await stands(w, 'bear')).tag, wolf.tag);
});

test('2550: as before while the party holds, and for whoever is alone', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  await w.party(a, b);
  await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  await stands(w, 'twin_uni');
  await ask(b, 'wolf');
  const wolf = await stands(w, 'wolf');
  assert.equal(wolf.tag, `own:${a.charId}`, 'one tag for one world');
  assert.deepEqual([sees(a, wolf.net), sees(b, wolf.net)], [true, true]);
  await ask(c, 'wolf');
  assert.equal((await stands(w, 'wolf')).tag, `own:${c.charId}`);
});

test('2550: the tag is with the row: a simulator that comes back is told it', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  await stands(w, 'twin_uni');
  await parts(w, b);
  await ask(a, 'wolf');
  const wolf = await stands(w, 'wolf');
  assert.equal(w.server.world['cells'].getCached(CELL)?.placed[`n:${wolf.net}`]?.owner?.tag, wolf.tag);
  const seen = { placed: Object.values(w.server.world['cells'].getCached(CELL)!.placed) } as never;
  w.server.world['withPeerView'](CELL, seen, {});
  assert.equal((seen as { placed: Body[] }).placed.find((p) => p['netId'] === wolf.net)?.['own'], wolf.tag);
});

test('2550, the rest: an enemy of the leader\'s who stood there before the party parted does not meet the friend any more', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a, 'wolf');
  const wolf = await stands(w, 'wolf');
  await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  const twin = await stands(w, 'twin_uni');
  assert.equal(wolf.tag, twin.tag);
  assert.deepEqual(evs(w.peer, 'SpawnOwn'), [], 'one tag while the party holds');
  await parts(w, b);
  const now = (net: number, was: string): string => (evs(w.peer, 'SpawnOwn').filter((e) => e['netId'] === net).at(-1)?.['own'] ?? was) as string;
  assert.deepEqual([tags(w, b).includes(now(twin.net, twin.tag)), tags(w, a).includes(now(twin.net, twin.tag))], [true, true], 'the one who came for both meets both');
  assert.deepEqual([tags(w, b).includes(now(wolf.net, wolf.tag)), tags(w, a).includes(now(wolf.net, wolf.tag))], [false, true], 'the wolf meets Ada alone');
  const row = w.server.world['cells'].getCached(CELL)?.placed[`n:${wolf.net}`]?.owner;
  assert.equal(row?.tag ?? `own:${a.charId}`, now(wolf.net, wolf.tag), 'kept with its row');
  const said = evs(w.peer, 'SpawnOwn').length;
  await settle(2500);
  assert.equal(evs(w.peer, 'SpawnOwn').length, said, 'said once');
});

test('2550, the rest: the party parts between the ask and the naming: the new tag comes after the name', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  await stands(w, 'twin_uni');
  await ask(a, 'wolf');
  await parts(w, b);
  const asked = evs(w.peer, 'QuestSpawn').filter((e) => e['recordId'] === 'wolf').at(-1)!, tempId = 1000 + ++temp;
  w.peer.sendEvent('ObjectSpawnRequest', { ...at('wolf'), tempId, forId: asked['forId'] as number });
  await until(() => evs(w.peer, 'ObjectSpawnAck').some((e) => e['tempId'] === tempId), 'its name');
  await settle(2500);
  const net = evs(w.peer, 'ObjectSpawnAck').find((e) => e['tempId'] === tempId)!['netId'];
  const all = w.peer.inbox.events, named = all.findIndex((e) => e.name === 'ObjectSpawnAck' && (e.value as Body)['tempId'] === tempId);
  const told = all.findIndex((e) => e.name === 'SpawnOwn' && (e.value as Body)['netId'] === net);
  assert.ok(told > named, `named at ${named}, told the tag at ${told}: a simulator knows nobody by a name it has not been given`);
  const tag = (all[told]!.value as Body)['own'] as string;
  assert.deepEqual([tags(w, a).includes(tag), tags(w, b).includes(tag)], [true, false]);
});

test('2550, the rest: nobody stands in its cell, and the row is on disk only: the simulator is told, and the row has the new tag', async (t) => {
  const w = await questWorld(t, {});
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await ask(a, 'wolf');
  const wolf = await stands(w, 'wolf');
  await ask(a, 'twin_uni');
  await ask(b, 'twin_uni');
  await stands(w, 'twin_uni');
  const world = w.server.world, own = world as unknown as { partTags?: () => void };
  own.partTags = () => {}; // the party parts, and the tags are not looked at before the cell has left memory
  await parts(w, b);
  delete own.partTags;
  await world['cells'].flushKey(CELL);
  assert.equal(world['cells'].evictClean(CELL), true);
  world.reconcileOwnTags();
  await settle(300);
  const tag = evs(w.peer, 'SpawnOwn').filter((e) => e['netId'] === wolf.net).at(-1)?.['own'];
  assert.equal(typeof tag, 'string', 'the simulator is told');
  assert.notEqual(tag, wolf.tag);
  assert.equal((await world['cells'].get(CELL)).placed[`n:${wolf.net}`]?.owner?.tag ?? `own:${a.charId}`, tag, 'and the row on disk has it');
});
