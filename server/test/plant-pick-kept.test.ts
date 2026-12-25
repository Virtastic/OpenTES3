// Finding 451: a plant holds a levelled list with a chance of nothing. The player's engine rolled it
// and showed the pick; the server rolled this character's copy again, often as empty, and refused
// the take as 'gone': the client took the flower back out of the pack. What the plant's own list
// could have given stands; anything else is still the server's roll.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimedRoll, type LevList } from '../src/core/organic-loot.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { CellDoc } from '../src/persist/cellstore.js';

const lists: Record<string, LevList> = {
  random_coda: { cn: 10, fl: 0, e: [['ingred_bc_coda_flower', 1]] },
  random_book: { cn: 0, fl: 0, e: [['bk_cheap', 1], ['bk_dear', 1]] },
};

test('finding 451: only what the plant\'s own list can give is taken from the claim', () => {
  const plant: [number, string][] = [[1, 'random_coda']];
  const flower = (n: number) => [{ id: 'ingred_bc_coda_flower', n }];
  assert.deepEqual(claimedRoll(plant, lists, flower(1)), flower(1));
  assert.equal(claimedRoll(plant, lists, flower(2)), undefined, 'more than the record holds');
  assert.equal(claimedRoll(plant, lists, [{ id: 'daedric_helm', n: 1 }]), undefined, 'not in the list');
  assert.equal(claimedRoll(plant, lists, [...flower(1), { id: 'daedric_helm', n: 1 }]), undefined, 'one bad item spoils the claim');
  assert.equal(claimedRoll(plant, lists, []), undefined, 'an empty plant is rolled by the server (it may have regrown)');
  assert.equal(claimedRoll([[1, 'random_book'], [3, 'misc_soulgem_lesser']], lists, [{ id: 'bk_dear', n: 1 }]), undefined,
    'a supply chest (a fixed entry) is always the server\'s roll');
});

test('finding 451: a flower the player picked stays picked when the server would have rolled nothing', async (t) => {
  // The real tables' way in: two placed plants whose list always rolls nothing on the server.
  const dir = mkdtempSync(join(tmpdir(), 'plant-tables-'));
  writeFileSync(join(dir, 'ref-positions.json'), JSON.stringify({ '0,0': { 'c:78:0': [0, 0, 0, 1], 'c:79:0': [0, 0, 0, 1] } }));
  writeFileSync(join(dir, 'organic-loot.json'), JSON.stringify({ lists: { random_coda: { cn: 100, fl: 0, e: [['ingred_bc_coda_flower', 1]] } },
    conts: { flora_bc_podplant_03: [[1, 'random_coda']] }, refs: { '0,0': { 'c:78:0': 'flora_bc_podplant_03', 'c:79:0': 'flora_bc_podplant_03' } } }));
  const had = process.env['OMW_PHASE_TABLES'];
  process.env['OMW_PHASE_TABLES'] = dir;
  t.after(() => { if (had === undefined) delete process.env['OMW_PHASE_TABLES']; else process.env['OMW_PHASE_TABLES'] = had; });
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const ref = (index: number) => ({ __refnum: { index, contentFile: 0 } });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Picker');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const pick = async (index: number, opId: number, itemId: string) => {
    c.sendEvent('ContainerOpen', { ref: ref(index), cellKey: '0,0', contents: [{ id: itemId, n: 1 }], organic: true });
    await c.waitEvent('ContainerState');
    c.sendEvent('ContainerOpRequest', { ref: ref(index), cellKey: '0,0', opId, op: 'take', itemId, n: 1 });
    return (await c.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  };
  assert.equal((await pick(78, 1, 'ingred_bc_coda_flower')).ok, true, 'the flower the player saw is theirs');
  const doc = await (server.world as unknown as { cells: { get(k: string): Promise<CellDoc> } }).cells.get('0,0');
  assert.deepEqual(Object.values(doc.containers['c:78:0']!.views!)[0]!.items, [], 'and their plant is picked');
  assert.equal((await pick(79, 2, 'daedric_helm')).ok, false, 'an item the plant cannot hold is still refused');
});
