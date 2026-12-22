// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: buying, selling, picking up, taking all, handing in and brewing with every message 300 ms and 2 s late.
// The game does not wait for answers (it moves the items at once and tells the server), so neither does this
// client: it waits only where the game does (the conversation, a pickup, a new record's id, a trade's purse).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { Connection } from '../src/net/connection';
import { NetDelay } from '../src/net/netdelay';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

type Row = { id: string; n: number };
const WAIT = 30_000;
const ref = (index: number) => ({ ref: { __refnum: { index, contentFile: 1 } }, cellKey: '0,0' });
const MERCHANT = ref(11), CHEST = ref(12), RING = ref(13);

for (const rtt of [300, 2_000]) {
  test(`answers ${rtt} ms late: nothing lost, doubled or refused`, async (t) => {
    Connection.netDelay = () => new NetDelay(rtt / 2);
    t.after(() => { Connection.netDelay = undefined; });
    const dataDir = tmpDataDir(t);
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
    t.after(() => server.close());
    const c = await TestClient.connect(server.port);
    c.hello(); await c.waitJson('SessionHelloOk', WAIT);
    c.register('Slow', 'hunter22');
    const charId = String((await c.waitJson('SessionWelcome', WAIT))['characterId']);
    c.sendJson({ t: 'SessionReady' });
    await c.waitEvent('PlayerList', () => true, WAIT);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', () => true, WAIT);

    const pack = new Map<string, number>([['gold_001', 100], ['iron_dagger', 1], ['quest_box', 1], ['ingred_a', 2], ['ingred_b', 2]]);
    const add = (id: string, n: number): void => { const v = (pack.get(id) ?? 0) + n; if (v) pack.set(id, v); else pack.delete(id); };
    const rows = (): Row[] => [...pack].map(([id, n]) => ({ id, n })).sort((a, b) => a.id.localeCompare(b.id));
    const gain = (id: string, n: number): void => { add(id, n); c.sendEvent('PlayerItemAcquired', { id, n }); };
    const declare = (): void => c.sendEvent('PlayerInventory', { items: rows(), isrc: 1 });
    declare();
    let op = 0;
    const ops: number[] = [];
    const cont = (body: Record<string, unknown>): void => { ops.push(++op); c.sendEvent('ContainerOpRequest', { opId: op, ...body } as never); };

    // take all out of a chest: the open and the takes in one breath
    c.sendEvent('ContainerOpen', { ...CHEST, contents: [{ id: 'chest_a', n: 5 }, { id: 'chest_b', n: 1 }] });
    for (const [id, n] of [['chest_a', 5], ['chest_b', 1]] as const) { cont({ ...CHEST, op: 'take', itemId: id, n }); gain(id, n); }
    declare();
    // a pickup: the ring comes with the answer
    c.sendEvent('ObjectTakeRequest', { ...RING, opId: 900, itemId: 'floor_ring', n: 1 });
    // a hand-in: the box goes, the reward comes, the stage is written
    c.sendEvent('JournalEntry', { questId: 'test_quest', index: 10 });
    add('quest_box', -1); gain('reward_sword', 1); declare();
    // a trade starts with the conversation
    c.sendEvent('DialogueLock', { ...MERCHANT, want: true });
    // and a brew with the record
    c.sendEvent('RecordCreate', { tempId: 1, kind: 'potion', data: { name: 'Slow Broth', value: 10 } });

    const took = (await c.waitEvent('ObjectTakeResult', () => true, WAIT)).value as { ok: boolean };
    assert.equal(took.ok, true); gain('floor_ring', 1);
    const lock = (await c.waitEvent('DialogueLockResult', () => true, WAIT)).value as { granted: boolean };
    assert.equal(lock.granted, true);
    // sell the dagger for 10, buy the lamp for 30: one offer
    c.sendEvent('ContainerOpen', { ...MERCHANT, contents: [{ id: 'shop_lamp', n: 1 }], gold: 500 });
    c.sendEvent('BarterDone', { ...MERCHANT, got: [{ id: 'shop_lamp', n: 1 }], gave: [{ id: 'iron_dagger', n: 1 }], gold: -20 });
    cont({ ...MERCHANT, op: 'take', itemId: 'shop_lamp', n: 1 }); gain('shop_lamp', 1);
    cont({ ...MERCHANT, op: 'put', itemId: 'iron_dagger', n: 1 }); add('iron_dagger', -1);
    add('gold_001', -20); declare();
    const made = ((await c.waitEvent('RecordCreateAck', () => true, WAIT)).value as { recordNetId: string }).recordNetId;
    add('ingred_a', -2); add('ingred_b', -2); gain(made, 2); declare();
    const result = async (id: number) => (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id, WAIT)).value as { ok: boolean; reason?: string };
    for (const id of [...ops]) assert.deepEqual([id, (await result(id)).reason], [id, undefined]);
    cont({ ...MERCHANT, op: 'gold', goldDelta: 20 }); // the purse, once every item op is answered
    assert.equal((await result(op)).ok, true, 'the purse');

    for (const e of c.inbox.events) {
      if (e.name === 'ContainerOpResult' || e.name === 'ObjectTakeResult') assert.equal((e.value as { ok: boolean }).ok, true, JSON.stringify(e.value));
      assert.ok(!/Refused$/.test(e.name), `${e.name} ${JSON.stringify(e.value)}`);
    }
    const stored = async (): Promise<Row[]> => {
      await server.world.drain(); await server.flush();
      return ((readPlayerDoc(dataDir, charId) as { inventory: Row[] }).inventory).map(({ id, n }) => ({ id, n })).sort((a, b) => a.id.localeCompare(b.id));
    };
    assert.deepEqual(await stored(), rows(), 'the record is the pack');
    const reopen = async (r: typeof CHEST): Promise<string[]> => {
      c.inbox.events.length = 0;
      c.sendEvent('ContainerOpen', { ...r, contents: [] });
      return ((await c.waitEvent('ContainerState', () => true, WAIT)).value as { items?: Row[] }).items!.map((i) => `${i.id} ${i.n}`);
    };
    assert.deepEqual(await reopen(CHEST), [], 'the chest is empty for this character');
    assert.deepEqual(await reopen(MERCHANT), ['iron_dagger 1'], 'the shop has the dagger and no lamp');
    c.ws.terminate(); await c.closed;
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(await stored(), rows(), 'and after the page is gone');
  });
}
