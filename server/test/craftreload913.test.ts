// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 913: a brew, an enchantment, a repair and a recharge, each followed at once by a dead
// connection, a server restart or a sim peer restart: the product and its cost are both there afterwards, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const PASS = 'peer-secret-913';
type Row = { id: string; n: number };
type Doc = { inventory?: Row[]; itemStates?: Record<string, { n: number; charge?: number; condition?: number; soul?: string }[]> };
const boot = (dataDir: string) => startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
  configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 } } });
const count = (d: Doc, id: string): number => (d.inventory ?? []).filter((i) => i.id === id).reduce((a, i) => a + i.n, 0);

async function crafter(server: RunningServer, name: string): Promise<{ c: TestClient; charId: string }> {
  const c = await TestClient.connect(server.port);
  const { welcome } = await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  // a character that never showed itself has no record to come back to
  c.sendEvent('PlayerAppearance', { name, race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior' });
  return { c, charId: String(welcome['characterId']) };
}
const drop = async (c: TestClient): Promise<void> => { c.ws.terminate(); await c.closed; };

test('finding 913: a private item id is nobody else\'s: it is never stored', async (t) => {
  const dataDir = tmpDataDir(t);
  const server = await boot(dataDir);
  t.after(() => server.close());
  const { c, charId } = await crafter(server, 'Private');
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: 'Generated:0x9', n: 2 }, { id: '$dynamic3', n: 1 }], isrc: 1 });
  await c.waitUntil(() => true);
  await new Promise((r) => setTimeout(r, 150));
  await server.flush();
  assert.deepEqual((readPlayerDoc(dataDir, charId) as Doc).inventory, [{ id: 'iron dagger', n: 1 }]);
  await drop(c);
});

// What the client sends for each kind, in its order (identity.lua packTick, world.lua): the record first, and
// when its id is there the credit and the declaration in one go. `make` is everything after the pack before.
type Kind = { name: string; before: { items: Row[]; itemStates?: Doc['itemStates'] }; make: (c: TestClient) => Promise<void>;
  check: (d: Doc) => Record<string, number>; done: Record<string, number>; undone: Record<string, number> };
let temp = 0;
async function record(c: TestClient, kind: string, data: Record<string, unknown>): Promise<string> {
  const tempId = ++temp;
  c.sendEvent('RecordCreate', { tempId, kind, data } as never);
  const ack = await c.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === tempId);
  return (ack.value as { recordNetId: string }).recordNetId;
}
const declare = (c: TestClient, items: Row[], itemStates: unknown = {}): void =>
  c.sendEvent('PlayerInventory', { items, itemStates, isrc: 1 } as never);
const KINDS: Kind[] = [
  { name: 'a brew', before: { items: [{ id: 'gold_001', n: 9 }, { id: 'ingred_a', n: 3 }, { id: 'ingred_b', n: 3 }] },
    make: async (c) => {
      const id = await record(c, 'potion', { name: 'Broth', value: 10 });
      c.sendEvent('PlayerItemAcquired', { id, n: 3 });
      declare(c, [{ id: 'gold_001', n: 9 }, { id, n: 3 }]);
    },
    check: (d) => ({ gold: count(d, 'gold_001'), a: count(d, 'ingred_a'), b: count(d, 'ingred_b'), made: madeCount(d) }),
    done: { gold: 9, a: 0, b: 0, made: 3 }, undone: { gold: 9, a: 3, b: 3, made: 0 } },
  { name: 'an enchantment by a trader', before: { items: [{ id: 'gold_001', n: 500 }, { id: 'iron saber', n: 1 }, { id: 'misc_soulgem_petty', n: 1 }],
      itemStates: { misc_soulgem_petty: [{ n: 1, soul: 'rat' }] } },
    make: async (c) => {
      const ench = await record(c, 'enchantment', { type: 1, cost: 2, charge: 20, isAutocalc: false,
        effects: [{ id: 'firedamage', range: 1, area: 0, duration: 1, magnitudeMin: 1, magnitudeMax: 2 }] });
      const id = await record(c, 'weapon', { name: 'Ember', model: 'meshes/w/w_saber_iron.nif', icon: 'icons/w/tx_saber_iron.dds', weight: 15, value: 50, type: 1, enchantCapacity: 5, enchant: ench });
      c.sendEvent('PlayerItemAcquired', { id, n: 1 });
      declare(c, [{ id: 'gold_001', n: 100 }, { id, n: 1 }]);
    },
    check: (d) => ({ gold: count(d, 'gold_001'), saber: count(d, 'iron saber'), gem: count(d, 'misc_soulgem_petty'), made: madeCount(d) }),
    done: { gold: 100, saber: 0, gem: 0, made: 1 }, undone: { gold: 500, saber: 1, gem: 1, made: 0 } },
  { name: 'a repair with a hammer', before: { items: [{ id: 'iron saber', n: 1 }, { id: 'hammer_repair', n: 1 }],
      itemStates: { 'iron saber': [{ n: 1, condition: 40 }], hammer_repair: [{ n: 1, condition: 20, own: true, t: 'Repair' }] } as never },
    make: async (c) => declare(c, [{ id: 'iron saber', n: 1 }, { id: 'hammer_repair', n: 1 }],
      { 'iron saber': [{ n: 1, condition: 60 }], hammer_repair: [{ n: 1, condition: 19, own: true, t: 'Repair' }] }),
    check: (d) => ({ saber: d.itemStates?.['iron saber']?.[0]?.condition ?? -1, hammer: d.itemStates?.hammer_repair?.[0]?.condition ?? -1 }),
    done: { saber: 60, hammer: 19 }, undone: { saber: 40, hammer: 20 } },
  { name: 'a recharge with a soul gem', before: { items: [{ id: 'fire ring', n: 1 }, { id: 'misc_soulgem_petty', n: 1 }],
      itemStates: { 'fire ring': [{ n: 1, charge: 5 }], misc_soulgem_petty: [{ n: 1, soul: 'rat' }] } },
    make: async (c) => declare(c, [{ id: 'fire ring', n: 1 }], { 'fire ring': [{ n: 1, charge: 35 }] }),
    check: (d) => ({ ring: Math.round(d.itemStates?.['fire ring']?.[0]?.charge ?? -1), gem: count(d, 'misc_soulgem_petty') }),
    done: { ring: 35, gem: 0 }, undone: { ring: 5, gem: 1 } },
];
const madeCount = (d: Doc): number => (d.inventory ?? []).filter((i) => i.id.startsWith('mp_')).reduce((a, i) => a + i.n, 0);

const settle = async (server: RunningServer, dataDir: string, charId: string, ok: (d: Doc) => boolean): Promise<Doc> => {
  let d: Doc = {};
  for (let i = 0; i < 40; i++) {
    await server.flush();
    d = readPlayerDoc(dataDir, charId) as Doc;
    if (ok(d)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return d;
};
function seedBefore(server: RunningServer, charId: string, k: Kind): void {
  server.playerStore.update(charId, (d) => { Object.assign(d, structuredClone({ inventory: k.before.items, itemStates: k.before.itemStates ?? {} })); });
}

for (const k of KINDS) {
  test(`finding 913: ${k.name}, then the page is gone: there afterwards, once, and paid once`, async (t) => {
    const dataDir = tmpDataDir(t);
    let server = await boot(dataDir);
    t.after(() => server.close());
    const states = k.before.itemStates !== undefined && !k.name.includes('enchantment'); // the peer reports wear and charge
    const peer = states ? await TestClient.simPeer(server.port, PASS) : undefined;
    const { c, charId } = await crafter(server, 'Maker');
    seedBefore(server, charId, k);
    await k.make(c);
    await drop(c); // no goodbye: a closed tab, a reload, a dead link
    const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    assert.deepEqual(k.check(await settle(server, dataDir, charId, (d) => same(k.check(d), k.done))), k.done, 'after the drop');
    // the sim peer goes and a new one comes; then the character plays on, and the server is restarted
    if (peer) { await drop(peer); await TestClient.simPeer(server.port, PASS, 'simpeer-next'); }
    const back = await TestClient.connect(server.port);
    const w = await back.joinExisting('Maker');
    assert.deepEqual(k.check(w['playerRecord'] as Doc), k.done, 'what the next page is given');
    back.sendCellChange('0,0', 0, 0, 0);
    await drop(back);
    await server.close();
    server = await boot(dataDir);
    assert.deepEqual(k.check(readPlayerDoc(dataDir, charId) as Doc), k.done, 'after the restart');
  });
}

for (const k of KINDS.slice(0, 2)) {
  test(`finding 913: ${k.name}, the page gone before the id came: nothing made and nothing paid`, async (t) => {
    const dataDir = tmpDataDir(t);
    const server = await boot(dataDir);
    t.after(() => server.close());
    const { c, charId } = await crafter(server, 'Early');
    seedBefore(server, charId, k);
    c.sendEvent('RecordCreate', { tempId: ++temp, kind: 'potion', data: { name: 'Broth', value: 10 } });
    await drop(c);
    await new Promise((r) => setTimeout(r, 200));
    await server.flush();
    assert.deepEqual(k.check(readPlayerDoc(dataDir, charId) as Doc), k.undone);
  });
}
