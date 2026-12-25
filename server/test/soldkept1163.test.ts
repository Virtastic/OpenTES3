// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1163: Caius's package, a writ, a letter: a line puts it into the pack and there is no second one. Sold by
// mistake, the original's merchant has it for ever; here it went with what players had sold in, one to two game days later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error a plain .mjs tool module
import { newState, collect, finish } from '../tools/quest-items.mjs';

test('finding 1163: sold to a merchant, it is there to be bought back weeks later; an ordinary thing is cleared out', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ soldKept: ['Writ_Test'] }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 95, contentFile: 0 } };
  const open = async (name: string, contents: { id: string; n: number }[] = []) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    c.sendEvent('PlayerInventory', { items: [{ id: 'writ_test', n: 1 }, { id: 'ash_yam', n: 1 }] });
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && (server.playerStore.getCached(p.charId)?.inventory?.length ?? 0) === 2), 'the pack');
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents });
    const s = (await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
    return { c, stock: s.items.filter((i) => i.n > 0).map((i) => `${i.id}:${i.n}`).sort() };
  };
  const { c } = await open('Seller', [{ id: 'arrow', n: 10 }]);
  for (const [i, itemId] of ['writ_test', 'ash_yam'].entries()) {
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: i + 1, op: 'put', itemId, n: 1 });
    assert.equal(((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === i + 1)).value as { ok: boolean }).ok, true, itemId);
  }
  server.api.world.advanceTime(24);
  assert.deepEqual((await open('Second')).stock, ['arrow:10', 'ash_yam:1', 'writ_test:1']);
  server.api.world.advanceTime(24);
  assert.deepEqual((await open('Third')).stock, ['arrow:10', 'writ_test:1']);
});

test('finding 1163: the three games: which items those are, and that none of them became bound', { skip: MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords(f: string): Iterable<never> };
  const st = newState();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) collect(st, r);
  const out = finish(st) as { soldKept: string[]; questItems: string[] };
  for (const id of ['bk_a1_1_caiuspackage', 'bk_a1_2_antabolistocosades', 'bk_a1_4_sharnsnotes', 'bk_a1_7_huleeyainformant', 'writ_varro', 'bladepiece_03', 'nerevarblade_01', 'key_ministry_ext', 'bk_treasuryorders',
    'dart_uniq_judgement', 'bk_letterfromllaalam2', 'devil_tanto_tgamg', 'ingred_innocent_heart', 'redoran_master_helm',
    'misc_uniq_egg_of_gold', 'ingred_guar_hide_girith', 'ingred_guar_hide_marsus', 'exquisite_shirt_01_rasha', 'ingred_gold_kanet_unique'])
    assert.ok(out.soldKept.includes(id), id);
  assert.ok(out.soldKept.length > 50 && out.soldKept.length < 200, `${out.soldKept.length}`);
  for (const id of ['gold_001', 'arrow', 'p_restore_health_s', 'skeleton_key']) assert.ok(!out.soldKept.includes(id), id);
});
