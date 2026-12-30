// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2594: a trader falls in two private fights while his shop goes on for everybody else. Each body has his own goods and what a
// quest asks for; what players had sold to him is in the shop, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type Body } from './partygroup';

const T = 50, ref = contentRef(T), SWORD = 'daedric longsword', WRIT = 'writ_test', YAM = 'ash_yam';
const OWN = [{ id: 'arrow', n: 10 }, { id: 'iron dagger', n: 3 }];

for (const lent of [false, true]) test(`finding 2594: ${lent ? 'something is bought out of the shop during the fight' : 'nothing leaves the shop'}: each thing sold to him is there once`, async (t) => {
  const w = await groupWorld(t, {}, undefined, { 'content-table.json': { storyActors: {}, soldKept: [WRIT] } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  let opId = 0;
  const op = async (f: Friend, what: 'take' | 'put', itemId: string, n = 1): Promise<boolean> => {
    const id = ++opId;
    f.c.sendEvent('ContainerOpRequest', { ref, cellKey: CELL, opId: id, op: what, itemId, n });
    return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === id)).value as { ok: boolean }).ok;
  };
  const look = async (f: Friend): Promise<string[] | undefined> => {
    const seen = eventsOf(f.c, 'ContainerState').length;
    f.c.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: [] });
    await until(() => eventsOf(f.c, 'ContainerState').length > seen, `${f.name} looks`);
    return (eventsOf(f.c, 'ContainerState').pop()!['items'] as { id: string; n: number }[]).filter((i) => i.n > 0).map((i) => `${i.id} ${i.n}`).sort();
  };
  w.peer.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: OWN, gold: 300 });
  const pack = [{ id: SWORD, n: 1 }, { id: WRIT, n: 1 }, { id: YAM, n: 1 }, { id: 'arrow', n: 5 }];
  c.c.sendEvent('PlayerInventory', { items: pack });
  await until(() => w.server.playerStore.getCached(c.charId)?.inventory?.length === pack.length, 'the pack');
  await settle(200);
  for (const i of pack) assert.equal(await op(c, 'put', i.id, i.n), true, `${i.id} is sold`);
  const stock = [...OWN.map((i) => ({ ...i })), { id: SWORD, n: 1 }, { id: WRIT, n: 1 }, { id: YAM, n: 1 }];
  stock[0]!.n += 5; // what the simulator's trader has, and with him each copy that is made of him

  const phases: string[] = [];
  for (const f of [a, b]) {
    w.blow(f, T);
    await until(() => w.server.forks.size === phases.length + 1, `${f.name} fights`);
    await until(() => w.server.world.variants.get(CELL, `c:${T}:1`, w.server.phases.keyOf(f.charId, CELL) ?? '') !== undefined, 'the copy');
    phases.push(w.server.phases.keyOf(f.charId, CELL)!);
    await settle(300);
  }
  assert.notEqual(phases[0], phases[1], 'two fights');
  if (lent) assert.equal(await op(c, 'take', SWORD), true, 'bought back');
  for (const [i, f] of [a, b].entries()) {
    w.copyDies(phases[i]!, T, f);
    await w.peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === phases[i]);
    w.peer.sendEvent('ContainerOpen', { ref, cellKey: CELL, vphase: phases[i], contents: stock });
    await settle(400);
    assert.deepEqual(await look(f), ['arrow 10', 'iron dagger 3', `${WRIT} 1`], `${f.name}'s body`);
    for (const id of [SWORD, YAM]) assert.equal(await op(f, 'take', id), false, `${f.name}: ${id}`);
    assert.equal(await op(f, 'take', WRIT), true);
  }
  assert.deepEqual(await look(c), ['arrow 15', `${YAM} 1`, ...(lent ? [] : [`${SWORD} 1`]), 'iron dagger 3', `${WRIT} 1`].sort(), 'the shop has lost nothing');
  assert.equal(await op(c, 'take', SWORD), !lent);
  assert.equal(await op(c, 'take', SWORD), false, 'one');
});
