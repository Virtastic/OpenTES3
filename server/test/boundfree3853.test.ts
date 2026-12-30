// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 3853: a quest item stayed bound after its quest was finished: nobody could drop or sell it, for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { startServer } from '../src/server';
import { Binding, questState, type Release } from '../src/core/binding';
import { DEFAULT_REWARD_ARTIFACTS } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error a plain .mjs tool module
import { newState, collect, finish } from '../tools/quest-items.mjs';

const fin = (q: string, i: number): boolean => q === 'a' && i === 100;

test('where a character is with a quest: a later stage does not open a finished one again', () => {
  assert.equal(questState(undefined, 'a', fin), 'none');
  assert.equal(questState({ journal: { A: 10 } }, 'a', fin), 'open');
  assert.equal(questState({ journal: { A: 100 } }, 'a', fin), 'finished');
  assert.equal(questState({ journal: { A: 120 }, journalLog: [{ q: 'A', i: 100 }, { q: 'A', i: 120 }] }, 'a', fin), 'finished');
});

test('the rule: free when every quest of it is finished, and then only what is no treasure', () => {
  const at: Record<string, 'none' | 'open' | 'finished'> = { done: 'finished', on: 'open' };
  const release: Release = {
    quests: new Map([['ring', ['done']], ['two', ['done', 'on']], ['later', ['new']], ['dear', ['done']], ['gift', ['done']], ['moon_and_star', ['done']], ['boots', ['done']], ['artifact_bittercup_01', ['cup']]]),
    value: (id) => (id === 'dear' ? 501 : 500), never: new Set(['moon_and_star']), state: (_c, q) => at[q] ?? 'none',
  };
  const b = new Binding(new Set(['ring', 'two', 'later', 'lone', 'dear']), new Set(['artifact_bittercup_01', 'boots']), Date.now, undefined, new Set(['gift', 'moon_and_star']), undefined, release);
  for (const how of ['drop', 'sell'] as const) {
    for (const id of ['ring', 'RING', 'gift', 'bread']) assert.equal(b.mayLeave('c', id, how), true, `${id} ${how}`);
    for (const id of ['two', 'later', 'lone', 'dear', 'moon_and_star', 'boots']) assert.equal(b.mayLeave('c', id, how), false, `${id} ${how}`);
    assert.equal(b.mayLeave(undefined, 'ring', how), false, 'nobody we know');
  }
  assert.equal(b.mayLeave('c', 'artifact_bittercup_01', 'sell'), true, 'the cup is sold');
  assert.equal(b.mayLeave('c', 'artifact_bittercup_01', 'drop'), false, 'and never laid down, where it asks the next one to drink');
  at.cup = 'open';
  assert.equal(b.mayLeave('c', 'artifact_bittercup_01', 'sell'), false, 'not while its quest is open');
  assert.equal(b.mayTrade('c', 'd', 'ring'), false, 'a trade is as it was');
});

test('on the wire: refused before the quest is finished, laid down and sold after it, and a sold one is there once', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ questItems: ['ring_test'], boundQuests: { Ring_Test: ['Q_Test'] } }));
  const phaseDir = tmpDataDir();
  writeFileSync(join(phaseDir, 'phase-ref-effects.json'), '{}'); // the quest table is read with it
  writeFileSync(join(phaseDir, 'phase-quests.json'), JSON.stringify({ q_test: { stages: [10, 100], branches: [100] } }));
  const before = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = phaseDir;
  t.after(() => { if (before === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = before; });
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 95, contentFile: 0 } };
  const enter = async (name: string, items: { id: string; n: number }[]): Promise<{ c: TestClient; charId: string }> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    c.sendEvent('PlayerInventory', { items });
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && (server.playerStore.getCached(p.charId)?.inventory?.length ?? 0) === items.length), 'the pack');
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents: [] });
    await c.waitEvent('ContainerState');
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  let opId = 0;
  const op = async (c: TestClient, what: 'put' | 'take'): Promise<{ ok: boolean; reason?: string }> => {
    const id = ++opId;
    c.sendEvent('ContainerOpRequest', { opId: id, ref: REF, cellKey: '0,0', op: what, itemId: 'ring_test', n: 1 });
    return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean; reason?: string };
  };
  const drop = async (c: TestClient, tempId: number): Promise<boolean> => {
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'ring_test', count: 1, cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, fromInventory: true });
    const mine = (e: { name: string; value: unknown }): boolean => (e.name === 'ObjectSpawnRefused' || e.name === 'ObjectSpawnAck') && (e.value as { tempId?: number }).tempId === tempId;
    await c.waitUntil(() => c.inbox.events.some(mine), 'drop answer');
    return c.inbox.events.find(mine)!.name === 'ObjectSpawnAck';
  };
  const a = await enter('Bound A', [{ id: 'ring_test', n: 2 }]);
  server.playerStore.update(a.charId, (d) => { d.journal = { Q_Test: 10 }; });
  assert.equal(await drop(a.c, 1), false, 'on the quest: stays');
  assert.equal((await op(a.c, 'put')).reason, 'bound');
  server.playerStore.update(a.charId, (d) => { d.journal = { Q_Test: 100 }; });
  assert.deepEqual(await op(a.c, 'put').then((r) => [r.ok, r.reason]), [true, undefined], 'finished: sold');
  assert.equal(await drop(a.c, 2), true, 'finished: laid down');
  const b = await enter('Bound B', [{ id: 'bread', n: 1 }]);
  assert.equal((await op(b.c, 'take')).ok, true, 'somebody buys it');
  assert.equal((await op(b.c, 'take')).ok, false, 'there was one');
});

test('the three games: what a player reported belongs to a quest that ends', { skip: MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  // @ts-expect-error a plain .mjs tool module
  const { readRecords } = await import('../tools/esm-reader.mjs');
  const state = newState();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) collect(state, r);
  const { boundQuests } = finish(state) as { boundQuests: Record<string, string[]> };
  assert.deepEqual(boundQuests.ring_keley, ['ms_fargothring']);
  assert.deepEqual(boundQuests.nuccius_ring, ['ms_nuccius']);
  assert.deepEqual(boundQuests.artifact_bittercup_01, ['tg_bitterbribe']);
  assert.deepEqual(boundQuests.key_drarayne_thelas, ['fg_rathunt']);
  assert.ok(DEFAULT_REWARD_ARTIFACTS.includes('moon_and_star'));
});
