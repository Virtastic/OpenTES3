// OT3-629 (s454): a CONJURED bound item (Bound Dagger's bound_dagger) is worn and relayed for as
// long as the client wears it, but it is never a possession: never checked against the pack (the
// client keeps it out of every declaration), never a credit, never stored. Before, the blade was
// relayed only while its acquisition credit lasted (to the next 2 s snapshot); the next equipment
// claim went out without it, viewers saw an empty hand, and the peer's avatar shed the blade it
// was fighting with. And a credit folded at logout made it a permanent weapon on relog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Eq = { id: number; slots: Record<string, string> };
const norm = (v: unknown): Record<string, string> => {
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), x as string]));
  const kv = (v as { __kv?: [unknown, string][] }).__kv;
  if (kv) return Object.fromEntries(kv.map(([k, x]) => [String(k), x]));
  if (Array.isArray(v)) return Object.fromEntries(v.map((x, i) => [String(i + 1), x as string]));
  return v as Record<string, string>;
};
const invIds = (doc: Record<string, unknown> | undefined): string[] =>
  ((doc?.['inventory'] as { id: string }[] | undefined) ?? []).map((i) => i.id.toLowerCase());

test('a conjured bound dagger stays in the relayed equipment across snapshots, and is never stored', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const b = await TestClient.connect(server.port); t.after(() => b.close());
  const { welcome, playerId: idA } = await a.joinAsNew('Conjurer'); await b.joinAsNew('Onlooker');
  const charId = welcome['characterId'] as string;
  for (const c of [a, b]) { c.sendCellChange('0,0', 0, 0, 0); await c.waitEvent('PlayerCellChange'); }
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }] });
  await sleep(100);
  const eqs = () => b.inbox.events.filter((e) => e.name === 'PlayerEquipment').map((e) => norm((e.value as Eq).slots));

  // The cast: the engine conjures the blade into the right hand; the 0.25 s diff says so first.
  a.sendEvent('PlayerItemAcquired', { id: 'bound_dagger', n: 1 });
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'bound_dagger']]) });
  await sleep(100);
  assert.deepEqual(eqs().at(-1), { 16: 'bound_dagger' }, 'the friend sees the conjured blade');
  // The next snapshot (bound items are never declared) spends the credit...
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }] });
  await sleep(100);
  // ...and the next claim (a ring put on mid-spell) must still carry the blade.
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: 'common_ring_01', n: 1 }] });
  await sleep(100);
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'bound_dagger'], [10, 'common_ring_01']]) });
  await sleep(3_300); // past the 3 s recheck, which used to leave a missing slot out for good
  assert.deepEqual(eqs().at(-1), { 16: 'bound_dagger', 10: 'common_ring_01' }, 'the blade is still in the hand after the snapshot');

  // A viewer arriving now is handed the live set, blade included.
  const c = await TestClient.connect(server.port); t.after(() => c.close());
  await c.joinAsNew('Latecomer');
  c.sendCellChange('0,0', 0, 0, 0); await c.waitEvent('PlayerCellChange');
  await sleep(300);
  const seen = c.inbox.events.filter((e) => e.name === 'PlayerEquipment' && (e.value as Eq).id === idA).map((e) => norm((e.value as Eq).slots));
  assert.deepEqual(seen.at(-1), { 16: 'bound_dagger', 10: 'common_ring_01' }, 'a newcomer sees the live blade (not the stored set)');

  // A declaration that lists one anyway (an old or a lying client) and a credit left unspent at
  // logout: neither may store a bound item.
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: 'common_ring_01', n: 1 }, { id: 'bound_longsword', n: 1 }] });
  await sleep(100);
  a.sendEvent('PlayerItemAcquired', { id: 'bound_dagger', n: 1 });
  await sleep(100);
  a.close();
  await a.closed;
  await sleep(300);
  await server.close();
  const doc = readPlayerDoc(dataDir, charId);
  assert.ok(doc, 'the character was stored');
  const ids = invIds(doc);
  assert.ok(ids.includes('iron dagger') && ids.includes('common_ring_01'), `the real items are kept: ${ids.join(',')}`);
  assert.ok(!ids.some((id) => id.startsWith('bound_')), `no bound item in the stored inventory: ${ids.join(',')}`);
  const eq = norm(doc['equipment'] ?? {});
  assert.deepEqual(eq, { 10: 'common_ring_01' }, 'the stored equipment leaves the conjured slot out');
});

// OT3-1597 (finding 133): the item a conjured one pushed out of its slot stays the slot's in the
// record (vanilla: Player::mPreviousItems, re-equipped when the effect ends). Before, a relog while
// Bound Dagger was out came back with the real dagger taken off for good.
test('a bound item over a worn one keeps the worn one stored for its slot, while the pack holds it', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const { welcome } = await a.joinAsNew('Swapper');
  const charId = welcome['characterId'] as string;
  a.sendCellChange('0,0', 0, 0, 0); await a.waitEvent('PlayerCellChange');
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: 'common_shoes_01', n: 1 }] });
  await sleep(100);
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger'], [7, 'common_shoes_01']]) });
  await sleep(100);
  // Bound Dagger over the dagger, Bound Boots over the shoes, a bound gauntlet over a slot the
  // record never had (nothing to keep), then the next claim mid-spell keeps both.
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'bound_dagger'], [7, 'bound_boots'], [5, 'bound_gauntlet_left']]) });
  await sleep(100);
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'bound_dagger'], [7, 'bound_boots'], [5, 'bound_gauntlet_left']]) });
  await sleep(100);
  a.close(); await a.closed; await sleep(300); await server.close();
  const doc = readPlayerDoc(dataDir, charId);
  assert.deepEqual(norm(doc?.['equipment'] ?? {}), { 16: 'iron dagger', 7: 'common_shoes_01' }, 'the real dagger and shoes stay their slots\'');
});
