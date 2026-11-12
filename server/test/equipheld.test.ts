// OT3-278 (wire F4): equipment is checked against the server's copy of the pack. A slot whose
// item is not held is left out of what is stored and relayed -- after a grace for the 2 s snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Eq = { id: number; slots: Record<string, string> };

test('equipping an item the pack does not hold is not relayed; one picked up just now is', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const b = await TestClient.connect(server.port); t.after(() => b.close());
  await a.joinAsNew('Wearer'); await b.joinAsNew('Viewer');
  for (const c of [a, b]) { c.sendCellChange('0,0', 0, 0, 0); await c.waitEvent('PlayerCellChange'); }
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }] });
  await sleep(100);
  const norm = (v: unknown): Record<string, string> => {
    if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), x as string]));
    const kv = (v as { __kv?: [unknown, string][] }).__kv;
    if (kv) return Object.fromEntries(kv.map(([k, x]) => [String(k), x]));
    if (Array.isArray(v)) return Object.fromEntries(v.map((x, i) => [String(i + 1), x as string]));
    return v as Record<string, string>;
  };
  const eqs = () => b.inbox.events.filter((e) => e.name === 'PlayerEquipment').map((e) => norm((e.value as Eq).slots));
  // The cheat: an artifact it never had, beside the dagger it does.
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger'], [9, 'ring_artifact']]) });
  await sleep(100);
  assert.deepEqual(eqs().at(-1), { 16: 'iron dagger' }, 'only the held item is worn for viewers');
  // Honest: picked up and equipped before the next snapshot -- credited the moment it arrived.
  a.sendEvent('PlayerItemAcquired', { id: 'steel cuirass', n: 1 });
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger'], [1, 'steel cuirass']]) });
  await sleep(100);
  assert.deepEqual(eqs().at(-1), { 16: 'iron dagger', 1: 'steel cuirass' });
  // Honest: worn first, the snapshot that holds it lands a moment later -> the full set goes out.
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger'], [1, 'steel cuirass'], [3, 'common_shirt_01']]) });
  await sleep(100);
  assert.deepEqual(eqs().at(-1), { 16: 'iron dagger', 1: 'steel cuirass' });
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: 'steel cuirass', n: 1 }, { id: 'common_shirt_01', n: 1 }] });
  await sleep(100);
  assert.deepEqual(eqs().at(-1), { 16: 'iron dagger', 1: 'steel cuirass', 3: 'common_shirt_01' });
});
