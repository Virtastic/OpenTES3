// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2363 (OT3-3346): [rules] homeThingsApart on the real server. What is laid down in a stronghold or the factor's estate is
// seen in one world: the owner's and their guests'. The screens are a model of what the page does with the messages (objects.lua): a room's
// state adds the things it names and takes none away; only ObjectDelete does.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { helpFor } from '../src/net/admin/help';
import { groupWorld, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';
import type { CellDoc, CellStore } from '../src/persist/cellstore';

const MANOR = 'Rethan Manor', ESTATE = "Raven Rock, Factor's Estate";
const ON = { rules: { homeThingsApart: true } };

/** The things on somebody's screen, by net id. */
function screen(f: Friend, room = MANOR): number[] {
  const on = new Set<number>();
  for (const e of f.c.inbox.events) {
    const v = e.value as Body;
    if (e.name === 'ObjectSpawnAck') on.add(v['netId'] as number);
    if (v?.['cellKey'] !== room) continue;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') for (const p of v['placed'] as Body[]) on.add(p['netId'] as number);
    if (e.name === 'ObjectPlace') on.add(v['netId'] as number);
    if (e.name === 'ObjectDelete' && typeof v['net'] === 'number') on.delete(v['net']);
  }
  return [...on].sort((a, b) => a - b);
}
let temp = 1, op = 1;
const drop = async (f: Friend, room = MANOR): Promise<number> => {
  const tempId = temp++;
  f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'misc_com_bottle_01', cellKey: room, x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  return ((await f.c.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
};
const take = async (f: Friend, net: number, room = MANOR): Promise<string> => {
  const opId = op++;
  f.c.sendEvent('ObjectTakeRequest', { opId, net, cellKey: room });
  const r = (await f.c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === opId)).value as { ok: boolean; reason?: string };
  return r.ok ? 'ok' : r.reason ?? 'no';
};
const docOf = (w: GroupWorld, room = MANOR): Promise<CellDoc> => (w.server.world as unknown as { cells: CellStore }).cells.get(room);
const things = async (w: GroupWorld, room = MANOR): Promise<number> => Object.keys((await docOf(w, room)).placed).length;

/** Avis has the manor; Brannoc and Cael have not. All three stand in it. */
async function manor(t: TestContext, extra: Record<string, unknown> = ON): Promise<{ w: GroupWorld; a: Friend; b: Friend; c: Friend }> {
  const w = await groupWorld(t, extra);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cael');
  a.c.sendEvent('JournalEntry', { questId: 'hh_stronghold', index: 100 });
  await settle(300);
  return { w, a, b, c };
}
const enter = async (w: GroupWorld, room: string, ...who: Friend[]): Promise<void> => { for (const f of who) await w.walk(f, room); await settle(300); };
const guestOf = (w: GroupWorld, host: Friend, guest: Friend): Promise<void> =>
  until(() => w.server.world.homeHost?.(guest.me, guest.me.cellKey!)?.charId === host.charId, `${guest.name} is ${host.name}'s guest`);

test('off (the default): everybody sees everything, and takes only what they laid down themselves', async (t) => {
  const { w, a, b } = await manor(t, {});
  w.party(a, b);
  await enter(w, MANOR, a, b);
  const trophy = await drop(a), gift = await drop(b);
  await settle(200);
  assert.deepEqual([screen(a), screen(b)], [[trophy, gift], [trophy, gift]]);
  assert.deepEqual([await take(a, gift), await take(b, trophy), await take(b, gift)], ['not_yours', 'guest', 'ok']);
  assert.deepEqual((await docOf(w)).homes, { [`n:${trophy}`]: a.charId }, 'whose it is, is written down all the same');
});

test('somebody passing by and the owner see each their own things, and neither can take the other\'s', async (t) => {
  const { w, a, c } = await manor(t);
  await enter(w, MANOR, a, c);
  const trophy = await drop(a), junk = await drop(c);
  await settle(200);
  assert.deepEqual([screen(a), screen(c)], [[trophy], [junk]]);
  assert.deepEqual([await take(c, trophy), await take(a, junk)], ['gone', 'gone']);
  c.c.sendEvent('ObjectDelete', { net: trophy, cellKey: MANOR });
  c.c.sendEvent('ObjectMove', { net: trophy, cellKey: MANOR, x: 9, y: 9, z: 9, rotZ: 0 });
  await settle(200);
  assert.equal((await docOf(w)).placed[`n:${trophy}`]?.x, 0);
  assert.deepEqual([await take(a, trophy), await take(c, junk)], ['ok', 'ok']);
  assert.equal(await things(w), 0);
});

test('a room somebody comes into shows them their own things only; the simulator is told of all', async (t) => {
  const { w, a, b, c } = await manor(t);
  await enter(w, MANOR, a);
  const trophy = await drop(a);
  w.party(a, b);
  w.peer.sendCellChange(MANOR, 0, 0, 0);
  await enter(w, MANOR, b, c);
  assert.deepEqual([screen(b), screen(c)], [[trophy], []], 'the guest and the stranger');
  const told = w.peer.inbox.events.some((e) => (e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === MANOR
    && ((e.value as Body)['placed'] as Body[]).some((p) => p['netId'] === trophy)));
  assert.ok(told);
});

test('what a guest lays down the host may take, and the guest; what the host laid down the guest may not', async (t) => {
  const { w, a, b, c } = await manor(t);
  w.party(a, b);
  await enter(w, MANOR, a, b, c);
  await guestOf(w, a, b);
  const trophy = await drop(a), one = await drop(b), two = await drop(b), three = await drop(b);
  await settle(200);
  assert.deepEqual([screen(a), screen(b), screen(c)], [[trophy, one, two, three], [trophy, one, two, three], []]);
  assert.deepEqual([await take(b, trophy), await take(a, one), await take(b, two)], ['guest', 'ok', 'ok']);
  const both = await Promise.all([take(a, three), take(b, three)]);
  assert.deepEqual(both.sort(), ['gone', 'ok'], 'both reach for it: one gets it');
  await settle(200);
  assert.deepEqual([screen(a), screen(b)], [[trophy], [trophy]]);
});

test('what lies there from before goes to the world of whoever laid it down', async (t) => {
  const { w, a, c } = await manor(t);
  await enter(w, MANOR, a, c);
  const trophy = await drop(a), junk = await drop(c);
  delete (await docOf(w)).homes; // as every room is today
  await enter(w, '0,0', a, c);
  for (const f of [a, c]) f.c.inbox.events.length = 0;
  await enter(w, MANOR, a, c);
  assert.deepEqual([screen(a), screen(c)], [[trophy], [junk]]);
  assert.deepEqual([await take(a, junk), await take(a, trophy), await take(c, junk)], ['gone', 'ok', 'ok']);
});

test('the limit is each world\'s own: a full house of one owner leaves room for everybody else', async (t) => {
  const { w, a, c } = await manor(t);
  await enter(w, MANOR, a, c);
  const first = await drop(a), doc = await docOf(w), row = doc.placed[`n:${first}`]!;
  for (let i = 1; i < 2000; i++) { doc.placed[`n:${9_000_000 + i}`] = { ...row, netId: 9_000_000 + i }; doc.homes![`n:${9_000_000 + i}`] = a.charId; }
  const full = temp++;
  a.c.sendEvent('ObjectSpawnRequest', { tempId: full, recordId: 'misc_com_bottle_01', cellKey: MANOR, x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  const no = (await a.c.waitEvent('ObjectSpawnRefused', (v) => (v as Body)['tempId'] === full)).value as Body;
  assert.equal(no['reason'], 'cell_full');
  assert.ok(await drop(c) > 0);
});

/** Asks to lay a bottle down; the reason when it is refused. */
const refused = async (f: Friend): Promise<unknown> => {
  const tempId = temp++;
  f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'misc_com_bottle_01', cellKey: MANOR, x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  return ((await f.c.waitEvent('ObjectSpawnRefused', (v) => (v as Body)['tempId'] === tempId)).value as Body)['reason'];
};

test('the second limit is the account\'s: over all its characters, wherever they laid it down; nobody else feels it', async (t) => {
  const { w, a, b, c } = await manor(t);
  await enter(w, MANOR, a, b, c);
  const first = await drop(b), doc = await docOf(w), row = doc.placed[`n:${first}`]!;
  for (let i = 1; i < 2000; i++) { doc.placed[`n:${9_000_000 + i}`] = { ...row, netId: 9_000_000 + i }; doc.homes![`n:${9_000_000 + i}`] = `another of theirs, ${i % 7}`; }
  assert.equal(await refused(b), 'cell_full', 'their own world holds one thing, their account 2000');
  w.party(a, b);
  await guestOf(w, a, b);
  assert.equal(await refused(b), 'cell_full', 'nor in the host\'s, where there is room');
  assert.ok(await drop(a) > 0 && await drop(c) > 0);
  assert.equal(await take(b, first), 'ok');
  assert.ok(await drop(b) > 0, 'one less: there is room for one');
  assert.equal(await refused(b), 'cell_full');
});

test('a guest\'s page reconnects inside the house: the room it is told is whole, and names what they may see by then', async (t) => {
  const { w, a, b } = await manor(t);
  await enter(w, MANOR, a, b);
  const his = await drop(b);
  w.party(a, b);
  await guestOf(w, a, b);
  const trophy = await drop(a), gift = await drop(b), other = await drop(b);
  await settle(200);
  /** The page keeps what it had until the room's whole list comes, and drops what that does not name (objects.lua dropStalePrev). */
  const back = async (left: Friend, meanwhile: () => Promise<void>): Promise<{ f: Friend; on: number[] }> => {
    left.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.id === left.id), 'gone');
    await meanwhile();
    const f = await w.join('Brannoc', true, MANOR);
    await settle(500);
    const first = f.c.inbox.events.find((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === MANOR)?.value as Body;
    assert.equal(first['actorsComplete'], true, 'else the page keeps what is gone');
    return { f, on: screen(f) };
  };
  const one = await back(b, async () => { assert.equal(await take(a, other), 'ok'); });
  assert.deepEqual(one.on, [his, trophy, gift], 'still a guest; what the host took meanwhile is gone');
  const two = await back(one.f, async () => { assert.equal(w.server.social.partyLeave(a.me.accountKey), 'ok'); });
  assert.deepEqual(two.on, [his, gift], 'the party ended while they were away');
  assert.deepEqual([await take(two.f, trophy), await take(two.f, gift)], ['gone', 'ok']);
});

test('the factor\'s estate: the owner is the host there, also when they follow their guest', async (t) => {
  const { w, a, b, c } = await manor(t);
  b.c.sendEvent('JournalEntry', { questId: 'CO_Estate', index: 50 });
  await settle(300);
  w.party(a, b);
  await enter(w, ESTATE, a, b, c);
  await until(() => w.server.partyPhase.worldOf(b.me, ESTATE) === a.charId, 'Brannoc follows Avis');
  const trophy = await drop(b, ESTATE), gift = await drop(a, ESTATE);
  await settle(200);
  assert.deepEqual([screen(a, ESTATE), screen(b, ESTATE), screen(c, ESTATE)], [[trophy, gift], [trophy, gift], []]);
  assert.deepEqual([await take(a, trophy, ESTATE), await take(c, trophy, ESTATE), await take(b, gift, ESTATE)], ['not_yours', 'gone', 'ok']);
});

test('switched on, off and on again over restarts: nothing is lost and nothing doubled', async (t) => {
  const { w, a, b } = await manor(t);
  w.party(a, b);
  await enter(w, MANOR, a, b);
  await guestOf(w, a, b);
  const trophy = await drop(a), gift = await drop(b);
  await w.stop();
  const off = await groupWorld(t, {}, undefined, {}, w.dataDir);
  const a2 = await off.join('Avis', true), b2 = await off.join('Brannoc', true);
  await enter(off, MANOR, a2, b2);
  assert.deepEqual([screen(a2), screen(b2)], [[trophy, gift], [trophy, gift]]);
  assert.equal(await take(a2, gift), 'not_yours');
  await off.stop();
  const on = await groupWorld(t, ON, undefined, {}, w.dataDir);
  const a3 = await on.join('Avis', true), c3 = await on.join('Cael', true);
  await enter(on, MANOR, a3, c3);
  assert.deepEqual([screen(a3), screen(c3)], [[trophy, gift], []]);
  assert.equal(await things(on), 2);
  assert.deepEqual([await take(a3, gift), await take(a3, trophy)], ['ok', 'ok']);
  assert.equal(await things(on), 0);
});

test('switched off with more than 2000 things in the room: a message holds 2000, their own first; nothing goes, and there is room again below 2000', async (t) => {
  const { w, a, c } = await manor(t);
  await enter(w, MANOR, a, c);
  const first = await drop(a), junk = await drop(c), doc = await docOf(w), hers = doc.placed[`n:${first}`]!, its = doc.placed[`n:${junk}`]!;
  const put = (n: number, like: typeof hers, home: string): void => { doc.placed[`n:${n}`] = { ...like, netId: n }; doc.homes![`n:${n}`] = home; };
  for (let i = 1; i < 1990; i++) put(9_000_000 + i, hers, a.charId);
  for (let i = 1; i < 30; i++) put(9_100_000 + i, its, c.charId); // Cael's are the newest: 1990 and 30
  (w.server.world as unknown as { cells: CellStore }).cells.markDirty(MANOR);
  await w.stop();
  const off = await groupWorld(t, {}, undefined, {}, w.dataDir);
  const a2 = await off.join('Avis', true), c2 = await off.join('Cael', true);
  await enter(off, MANOR, a2, c2);
  const told = (f: Friend): Body => f.c.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === MANOR).at(-1)!.value as Body;
  const count = (f: Friend): number[] => [screen(f).length, screen(f).filter((n) => n === junk || n > 9_100_000).length];
  assert.deepEqual([count(a2), count(c2)], [[2000, 10], [2000, 30]]);
  assert.deepEqual([told(a2)['actorsComplete'], told(c2)['actorsComplete']], [true, true], 'nothing was cut from the message besides');
  assert.equal(await things(off), 2020, 'all of it is still there');
  assert.deepEqual([await refused(a2), await refused(c2)], ['cell_full', 'cell_full']);
  for (let i = 1; i <= 20; i++) assert.equal(await take(c2, 9_100_000 + i), 'ok');
  assert.equal(await refused(c2), 'cell_full', '2000');
  assert.equal(await take(c2, junk), 'ok');
  assert.ok(await drop(c2) > 0);
  assert.equal(await things(off), 2000);
});

test('the dashboard says what the switch does', () => { assert.match(helpFor('rules', 'homeThingsApart')?.text ?? '', /Off \(default\)/); });
