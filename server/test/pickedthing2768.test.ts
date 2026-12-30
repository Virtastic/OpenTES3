// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2768: a thing somebody laid down and a friend picked up had its wear, charge and soul on the friend's record only
// from the next pack declaration on. What became of the thing in the moment before went without them: a filled gem was an empty one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { startServer, type RunningServer } from '../src/server';
import { closeTakes, openTake, savedTakes } from '../src/core/opentakes';
import type { Player } from '../src/core/players';
import type { CellStore } from '../src/persist/cellstore';
import type { PlayerDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';
const SWORD = 'iron_longsword';
const CHEST = { __refnum: { index: 301, contentFile: 0 } };
type St = { n?: number; condition?: number; charge?: number; soul?: string };
type T = { after(fn: () => unknown): void };

const boot = (dataDir: string): Promise<RunningServer> => startServer({
  requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
  configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 } },
});

async function enter(server: RunningServer, t: T, name: string): Promise<TestClient> {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.playerId = (await c.joinAsNew(name)).playerId;
  await c.waitEvent('PlayerList');
  server.playerStore.update(server.roster.get(c.playerId)!.charId, (d) => { // made, or the next login leaves the record alone
    d.appearance = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name } as unknown as NonNullable<PlayerDoc['appearance']>;
  });
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  let seq = 0;
  c.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => c.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return c;
}

/** Ada holds a filled gem and a worn sword and lays both down; Bea picks them up and her page has said so by id and count. */
async function handedOver(t: T) {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const ada = await enter(server, t, 'Ada'), bea = await enter(server, t, 'Bea');
  bea.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  ada.sendEvent('PlayerInventory', { items: [{ id: GEM, n: 1 }, { id: SWORD, n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: ada.playerId, itemStates: { [GEM]: [{ n: 1, soul: 'scamp' }], [SWORD]: [{ n: 1, condition: 37 }] } }] });
  await ada.waitEvent('SelfItemStates');
  let n = 0;
  for (const [id, state] of [[GEM, { soul: 'scamp' }], [SWORD, { condition: 37 }]] as const) {
    const tempId = ++n;
    ada.sendEvent('ObjectSpawnRequest', { tempId, recordId: id, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state });
    const { netId } = (await ada.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId)).value as { netId: number };
    bea.sendEvent('ObjectTakeRequest', { opId: 100 + n, net: netId, cellKey: '0,0', itemId: id, n: 1 });
    const r = (await bea.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 100 + tempId)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `the take was refused: ${r.reason}`);
    bea.sendEvent('PlayerItemAcquired', { id, n: 1 });
  }
  const p = server.roster.get(bea.playerId)!;
  await bea.waitUntil(() => p.itemsReported === 2, 'both reported');
  return { server, dataDir, bea, p, charId: p.charId };
}

async function found(server: RunningServer, t: T): Promise<{ count: (id: string) => number; states: Record<string, St[]> }> {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const rec = (await c.joinExisting('Bea'))['playerRecord'] as { inventory?: { id: string; n: number }[]; itemStates?: Record<string, St[]> };
  return { count: (id) => (rec.inventory ?? []).filter((i) => i.id === id).reduce((s, i) => s + i.n, 0), states: rec.itemStates ?? {} };
}
const worn = (states: Record<string, St[]>): unknown[] => [states[GEM]?.map((s) => s.soul), states[SWORD]?.map((s) => s.condition)];

test('finding 2768: the session ends before the next pack: the gem is filled and the sword worn', async (t) => {
  const { server, bea } = await handedOver(t);
  bea.close();
  await bea.closed;
  await new Promise((r) => setTimeout(r, 300)); // the logout's own write
  const got = await found(server, t);
  assert.deepEqual([got.count(GEM), got.count(SWORD)], [1, 1]);
  assert.deepEqual(worn(got.states), [['scamp'], [37]]);
});

test('finding 2768: the server dies before the next pack: the same', async (t) => {
  const { server, dataDir, charId } = await handedOver(t);
  await server.playerStore.flushKey(charId);
  const copy = tmpDataDir();
  cpSync(dataDir, copy, { recursive: true });
  const again = await boot(copy);
  t.after(() => again.close());
  const got = await found(again, t);
  assert.deepEqual([got.count(GEM), got.count(SWORD)], [1, 1]);
  assert.deepEqual(worn(got.states), [['scamp'], [37]]);
});

test('finding 2768: put into a chest before the next pack: the chest holds it as it was', async (t) => {
  const { server, bea, p, charId } = await handedOver(t);
  bea.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [] });
  await bea.waitEvent('ContainerState');
  let opId = 0;
  for (const [itemId, state] of [[GEM, { soul: 'scamp' }], [SWORD, { condition: 37 }]] as const) {
    bea.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId: ++opId, op: 'put', itemId, n: 1, stacks: [{ n: 1, ...state }] });
    const want = opId;
    const r = (await bea.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === want)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `the put was refused: ${r.reason}`);
  }
  const c = (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')?.containers['c:301:0'];
  const row = c?.views?.[charId]?.items ?? c?.items ?? [];
  assert.deepEqual(row.map((i) => [i.id, i.n, i.st]), [[GEM, 1, [{ n: 1, soul: 'scamp' }]], [SWORD, 1, [{ n: 1, condition: 37 }]]]);
  assert.equal(p.pickedSouls?.length ?? 0, 0, 'and the soul is owed to no other gem');
});

test('finding 2768: a pack that has told of it is the last word, and nothing is laid on it twice', async (t) => {
  const { server, bea, p } = await handedOver(t);
  bea.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: GEM, n: 1 }, { id: SWORD, n: 1 }], itemStates: { [GEM]: [{ n: 1, soul: 'scamp' }], [SWORD]: [{ n: 1, condition: 37 }] } });
  await bea.waitUntil(() => (p.pickedSouls?.length ?? 0) === 0, 'the pack was counted');
  bea.close();
  await bea.closed;
  await new Promise((r) => setTimeout(r, 300));
  const got = await found(server, t);
  assert.deepEqual([got.count(GEM), got.count(SWORD)], [1, 1]);
  assert.deepEqual(worn(got.states), [['scamp'], [37]]);
});

const FILLED = { __refnum: { index: 4242, contentFile: 0 } };
/** Bea holds one gem (`soul`: what is in it) and picks up a filled one that lies in the game; her page has said so by id and count. */
async function another(t: T, soul?: string) {
  const server = await boot(tmpDataDir());
  t.after(() => server.close());
  (server.world as unknown as { contentRefSoul: unknown }).contentRefSoul = (key: string) => (key === 'c:4242:0' ? { id: GEM, soul: 'scamp' } : undefined);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const bea = await enter(server, t, 'Bea'), p = server.roster.get(bea.playerId)!;
  bea.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: GEM, n: 1 }] });
  await bea.waitUntil(() => p.invDeclared === true, 'declared');
  p.declaredAhead?.clear(); // the first pack's things are no take that is still under way
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: bea.playerId, itemStates: { [GEM]: [{ n: 1, ...(soul ? { soul } : {}) }] } }] });
  if (soul) await bea.waitEvent('SelfItemStates');
  bea.sendEvent('ObjectTakeRequest', { opId: 1, ref: FILLED as never, cellKey: '0,0', itemId: GEM, n: 1 });
  const r = (await bea.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the take was refused: ${r.reason}`);
  bea.sendEvent('PlayerItemAcquired', { id: GEM, n: 1 });
  await bea.waitUntil(() => p.itemsReported === 1, 'reported');
  /** She lays down the one she had; what lies there. */
  const drop = async (): Promise<{ netId: number; soul: string | undefined }> => {
    bea.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: GEM, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state: soul ? { soul } : {} });
    const { netId } = (await bea.waitEvent('ObjectSpawnAck')).value as { netId: number };
    const lies = Object.values((server.world as unknown as { cells: CellStore }).cells.getCached('0,0')!.placed).find((o) => o.netId === netId);
    return { netId, soul: lies?.state?.soul };
  };
  const end = async () => { bea.close(); await bea.closed; await new Promise((r) => setTimeout(r, 300)); return found(server, t); };
  return { server, bea, p, drop, end };
}
const souls = (states: Record<string, St[]>): string[] => (states[GEM] ?? []).flatMap((s) => (s.soul ? Array<string>(s.n ?? 1).fill(s.soul) : [])).sort();

test('finding 2768: a filled gem of the game itself, beside an empty one: the session ends before the next pack', async (t) => {
  const { end } = await another(t);
  const got = await end();
  assert.equal(got.count(GEM), 2);
  assert.deepEqual(souls(got.states), ['scamp']);
});

test('finding 2768: the empty one laid down at once, a pack, and picked up again: one soul, in one gem', async (t) => {
  const { bea, p, drop, end } = await another(t);
  const lies = await drop();
  assert.equal(lies.soul, undefined, 'the empty one lies there');
  const told = p.packsTold ?? 0;
  bea.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: GEM, n: 1 }], itemStates: { [GEM]: [{ n: 1, soul: 'scamp' }] } });
  await bea.waitUntil(() => (p.packsTold ?? 0) > told, 'the pack was counted');
  assert.equal(p.pickedSouls?.length ?? 0, 0, 'no soul is owed any more');
  bea.sendEvent('ObjectTakeRequest', { opId: 2, net: lies.netId, cellKey: '0,0', itemId: GEM, n: 1 });
  await bea.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 2);
  bea.sendEvent('PlayerItemAcquired', { id: GEM, n: 1 });
  await bea.waitUntil(() => p.itemsReported === 2, 'reported');
  const got = await end();
  assert.equal(got.count(GEM), 2);
  assert.deepEqual(souls(got.states), ['scamp']);
});

test('finding 2768: she had a filled one herself and lays that down at once: each soul is in one place', async (t) => {
  const { p, drop, end } = await another(t, 'rat');
  assert.equal((await drop()).soul, 'rat');
  assert.equal(p.pickedSouls?.length ?? 0, 0, 'no soul is owed any more');
  const got = await end();
  assert.equal(got.count(GEM), 1);
  assert.deepEqual(souls(got.states), ['scamp']);
});

test('finding 2768: the page never showed what it picked up: the session\'s end puts it back as it was', () => {
  const p = { charId: 'c2768', invDeclared: true } as unknown as Player;
  openTake(p, { id: SWORD, n: 1, base: 1, at: 1_000, st: { condition: 37 } });
  assert.deepEqual(savedTakes(p), [{ c: '', r: '', id: SWORD, n: 1, b: 1, st: { condition: 37 } }], 'on disk as well');
  const doc: { inventory: { id: string; n: number }[]; itemStates?: Record<string, St[]> } = { inventory: [{ id: SWORD, n: 1 }] };
  assert.deepEqual(closeTakes(p, () => doc.inventory, doc).back, [SWORD]);
  assert.deepEqual(doc, { inventory: [{ id: SWORD, n: 2 }], itemStates: { [SWORD]: [{ n: 1 }, { n: 1, condition: 37 }] } });
});

test('finding 2768: of three filled gems picked up one has gone on already: two are filled, and her own empty ones stay empty', async (t) => {
  const server = await boot(tmpDataDir());
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const bea = await enter(server, t, 'Bea'), p = server.roster.get(bea.playerId)!;
  bea.sendEvent('PlayerInventory', { items: [{ id: GEM, n: 2 }] });
  await bea.waitUntil(() => p.invDeclared === true, 'declared');
  p.declaredAhead?.clear(); // the first pack's things are no take that is still under way
  p.paidAhead = new Map([[GEM, 1]]);
  server.world.valueMoved!(p, '0,0', { id: GEM, n: 3, states: [{ n: 3, soul: 'scamp' }], pickup: true });
  const doc = server.playerStore.getCached(p.charId)!, st = doc.itemStates?.[GEM] ?? [], units = (of: St[]): number => of.reduce((s, i) => s + (i.n ?? 1), 0);
  assert.equal(doc.inventory?.find((i) => i.id === GEM)?.n, 4);
  assert.equal(units(st.filter((s) => s.soul === 'scamp')), 2, 'filled');
  assert.ok(units(st) <= 4);
});
