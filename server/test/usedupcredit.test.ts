// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-666: AN ITEM ACQUIRED AND USED UP BETWEEN TWO DECLARATIONS DOES NOT COME BACK.
//
// s428 (release sweep on fa334381): a potion granted and drunk inside one 2 s inventory diff was
// back in the pack after the relog, its effect still running (OT3-613). The client credits a gain
// at once (PlayerItemAcquired); the server keeps the credit until the next PlayerInventory and
// folds what is left into the record at logout. The client sent a declaration only when the
// pack's fingerprint had changed, and gain-then-use leaves it as it was: no declaration, the
// credit stayed, the logout fold wrote the bottle into the record.
//
// The client now follows every credit with a declaration (identity.lua, Lua runner). This file
// pins the server's half: that declaration clears the credit whatever the relog timing, and
// what it shows as gone counts as "just left" for the effect it gave and for the drop it may
// have overtaken -- and the honest cases keep their bottle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
const PEER_PASS = 'usedup-peer';
const BRANDY = 'p_vintagecomberrybrandy1';
const PACK = [{ id: 'gold_001', n: 30 }];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Inv = { id: string; n: number }[];
type Rec = { inventory?: Inv; actives?: { id: string; elapsed: number }[] };

async function world(t: { after(fn: () => unknown): void }, economy: Record<string, unknown> = {}) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, economy },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  return { server, peer };
}

async function join(server: { port: number }, name: string): Promise<TestClient> {
  const c = await TestClient.connect(server.port);
  await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  // The Welcome carries a record only for a character with an appearance (past chargen).
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name });
  c.sendEvent('PlayerInventory', { items: PACK });
  await fence(c, 'pack');
  return c;
}

/** Every frame sent so far has been processed. */
async function fence(c: TestClient, tag: string): Promise<void> {
  c.sendEvent('ChatSend', { text: tag });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
}

/** Close, log in again, and return the record the Welcome carries. */
async function relog(server: { port: number }, c: TestClient, name: string): Promise<{ c: TestClient; rec: Rec }> {
  c.close();
  await c.closed;
  const again = await TestClient.connect(server.port);
  again.hello();
  await again.waitJson('SessionHelloOk');
  again.login(name, 'hunter22');
  const w = await again.waitJson('SessionWelcome');
  return { c: again, rec: (w['playerRecord'] ?? {}) as Rec };
}
const countOf = (rec: Rec, id: string) => (rec.inventory ?? []).filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);

// The whole of s428's step g, at three relog timings: at once, inside the 5 s departures grace
// (OT3-591) and after it and the 10 s source window. Drunk = the effect add, then the
// declaration without the bottle that the client now sends after a credit.
test('a potion gained and drunk inside one diff is gone after the relog, its effect kept, whenever the relog comes', async (t) => {
  const { server } = await world(t);
  const run = async (name: string, waitMs: number) => {
    let c = await join(server, name);
    c.sendEvent('PlayerItemAcquired', { id: BRANDY, n: 1 }); // the 0.25 s credit
    c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: BRANDY, effects: [0, 1] }], remove: [] });
    c.sendEvent('PlayerInventory', { items: PACK }); // the pack reads as it was declared: sent anyway now
    c.sendEvent('PlayerActivesSave', { list: [{ id: BRANDY, effects: [0, 1], mags: [30, 30], elapsed: 2 }] });
    await fence(c, 'drunk');
    await sleep(waitMs);
    const got = await relog(server, c, name);
    c = got.c;
    t.after(() => c.close());
    assert.equal(countOf(got.rec, BRANDY), 0, `${name}: the drunk bottle is back in the record after a relog ${waitMs} ms later: ${JSON.stringify(got.rec.inventory)}`);
    assert.equal(countOf(got.rec, 'gold_001'), 30, `${name}: the rest of the pack changed`);
    assert.deepEqual((got.rec.actives ?? []).map((a) => a.id), [BRANDY], `${name}: the running effect was not kept`);
  };
  await Promise.all([run('RelogNow', 0), run('RelogInGrace', 3_000), run('RelogLate', 10_500)]);
});

// The order the other way round: the drink lands in the frame before the declaration, so the
// declaration (which clears the credit) reaches the server ahead of the effect's add. The
// bottle was never in the record, so nothing named it as a source: the add was refused
// (active_spell_unknown), the avatar never got the effect and the save dropped it.
test('the effect of a potion gained and drunk inside one diff is accepted when its add lands after the declaration', async (t) => {
  const { server, peer } = await world(t);
  let c = await join(server, 'LateAdd');
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerItemAcquired', { id: BRANDY, n: 1 });
  c.sendEvent('PlayerInventory', { items: PACK });
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: BRANDY, effects: [0, 1] }], remove: [] });
  const fwd = await peer.waitEvent('AvatarActiveSpells');
  assert.equal(((fwd.value as { add: { id: string }[] }).add[0] ?? {}).id, BRANDY, 'the avatar did not get the potion\'s effect');
  c.sendEvent('PlayerActivesSave', { list: [{ id: BRANDY, effects: [0, 1], elapsed: 1 }] });
  await fence(c, 'saved');
  const got = await relog(server, c, 'LateAdd');
  c = got.c;
  t.after(() => c.close());
  assert.equal(countOf(got.rec, BRANDY), 0, 'the drunk bottle is back');
  assert.deepEqual((got.rec.actives ?? []).map((a) => a.id), [BRANDY], 'the running effect was not kept');
});

// A source nobody ever held is still refused: the credit is what names the bottle.
test('an effect whose item was never credited is still refused after a declaration', async (t) => {
  const { server, peer } = await world(t);
  const c = await join(server, 'NoSource');
  t.after(() => c.close());
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerInventory', { items: [...PACK, { id: 'iron_dagger', n: 1 }] });
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: BRANDY, effects: [0] }], remove: [] });
  await fence(c, 'nosource');
  await fence(c, 'nosource2');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').length, 0, 'an effect with no source reached the avatar');
});

// THE HONEST CONVERSES: nobody loses a bottle they did not drink.
test('a potion gained and kept is in the record exactly once after the relog', async (t) => {
  const { server } = await world(t);
  let c = await join(server, 'Keeper');
  c.sendEvent('PlayerItemAcquired', { id: BRANDY, n: 1 });
  c.sendEvent('PlayerInventory', { items: [...PACK, { id: BRANDY, n: 1 }] });
  await fence(c, 'kept');
  const got = await relog(server, c, 'Keeper');
  c = got.c;
  t.after(() => c.close());
  assert.equal(countOf(got.rec, BRANDY), 1, `kept bottle: ${JSON.stringify(got.rec.inventory)}`);
});

// This is also, on the wire, exactly what the fa334381 client sent for a potion gained and drunk
// inside one diff (a credit, then no declaration at all): the server cannot tell the two apart,
// and keeps the item. That is why the fix is the client's declaration after every credit.
test('a potion gained right before the connection drops (no declaration yet) is kept', async (t) => {
  const { server } = await world(t);
  let c = await join(server, 'Dropped');
  c.sendEvent('PlayerItemAcquired', { id: BRANDY, n: 1 });
  await fence(c, 'credited');
  const got = await relog(server, c, 'Dropped');
  c = got.c;
  t.after(() => c.close());
  assert.equal(countOf(got.rec, BRANDY), 1, `the credit was not folded in at logout: ${JSON.stringify(got.rec.inventory)}`);
});

test('two gained, one drunk inside the diff: one is left', async (t) => {
  const { server } = await world(t);
  let c = await join(server, 'OneOfTwo');
  c.sendEvent('PlayerItemAcquired', { id: BRANDY, n: 2 });
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: BRANDY, effects: [0] }], remove: [] });
  c.sendEvent('PlayerInventory', { items: [...PACK, { id: BRANDY, n: 1 }] });
  await fence(c, 'one');
  const got = await relog(server, c, 'OneOfTwo');
  c = got.c;
  t.after(() => c.close());
  assert.equal(countOf(got.rec, BRANDY), 1, `one of two drunk: ${JSON.stringify(got.rec.inventory)}`);
});

// OT3-591's race, for an item that was never in the record: picked up and dropped inside one
// diff, with the declaration (sent after every credit now) overtaking the drop on its async
// lane. The declaration clears the credit; what it showed as gone funds that one drop.
test('picked up and dropped inside one diff: the drop the declaration overtook is not refused, and funds one drop only', async (t) => {
  const { server } = await world(t, { refuseUnownedDrops: true });
  let c = await join(server, 'Overtaken');
  const drop = async (tempId: number): Promise<boolean> => {
    c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'silver_dagger', cellKey: CELL, x: 0, y: 0, z: 0, rotZ: 0, count: 1, fromInventory: true });
    const mine = (v: unknown) => (v as { tempId?: number }).tempId === tempId;
    return Promise.race([
      c.waitEvent('ObjectSpawnAck', mine, 10_000).then(() => true),
      c.waitEvent('ObjectSpawnRefused', mine, 10_000).then(() => false),
    ]);
  };
  c.sendEvent('PlayerItemAcquired', { id: 'silver_dagger', n: 1 });
  c.sendEvent('PlayerInventory', { items: PACK }); // the declaration first
  await fence(c, 'declared');
  assert.equal(await drop(1), true, 'an honest drop of a just-picked-up item was refused as unowned');
  assert.equal(await drop(2), false, 'the same pickup funded a second drop');
  await fence(c, 'dropped');
  const got = await relog(server, c, 'Overtaken');
  c = got.c;
  t.after(() => c.close());
  assert.equal(countOf(got.rec, 'silver_dagger'), 0, 'the dropped dagger is in the record');
});
