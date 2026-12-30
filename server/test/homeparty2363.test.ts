// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2363 (OT3-3346), [rules] homeThingsApart: a party forms or parts around the things in a home. A page adds what a room's state
// names and never takes away what it leaves out (objects.lua), so the server must say which things to let go of; and a thing that is on two
// screens for a moment is taken once.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';
import type { CellDoc, CellStore } from '../src/persist/cellstore';

const MANOR = 'Rethan Manor', ESTATE = "Raven Rock, Factor's Estate";

/** The things on somebody's screen, by net id, as the page keeps them: over every visit to the room. */
function screen(f: Friend, room = MANOR): number[] {
  const on = new Set<number>();
  for (const e of f.c.inbox.events) {
    const v = e.value as Body;
    if (v?.['cellKey'] !== room) continue;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') for (const p of v['placed'] as Body[]) on.add(p['netId'] as number);
    if (e.name === 'ObjectPlace') on.add(v['netId'] as number);
    if (e.name === 'ObjectDelete' && typeof v['net'] === 'number') on.delete(v['net']);
  }
  return [...on].sort((a, b) => a - b);
}
let temp = 1, op = 1;
const drop = async (f: Friend, room = MANOR, recordId = 'misc_com_bottle_01'): Promise<number> => {
  const tempId = temp++;
  f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: room, x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  return ((await f.c.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
};
const take = async (f: Friend, net: number, room = MANOR): Promise<string> => {
  const opId = op++;
  f.c.sendEvent('ObjectTakeRequest', { opId, net, cellKey: room });
  const r = (await f.c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === opId)).value as { ok: boolean; reason?: string };
  return r.ok ? 'ok' : r.reason ?? 'no';
};
const docOf = (w: GroupWorld, room = MANOR): Promise<CellDoc> => (w.server.world as unknown as { cells: CellStore }).cells.get(room);
const hostOf = (w: GroupWorld, f: Friend, room = MANOR): string | undefined => w.server.world.homeHost?.(f.me, room)?.charId;
const enter = async (w: GroupWorld, room: string, ...who: Friend[]): Promise<void> => { for (const f of who) await w.walk(f, room); await settle(300); };
const sees = (f: Friend, want: number[], why: string, room = MANOR): Promise<void> => until(() => screen(f, room).join() === want.join(), `${why}: ${f.name} sees ${want.join()}`);

/** They walk together again: the same two may ask each other once in half a minute only, which is not what is tested here. */
const together = (w: GroupWorld, a: Friend, b: Friend): void => { (w.server.social as unknown as { spamSent: Map<string, number[]> }).spamSent.clear(); w.party(a, b); };

/** Avis has the manor, Brannoc is their friend. Both stand in it, and each has laid something down there on their own. */
async function manor(t: TestContext): Promise<{ w: GroupWorld; a: Friend; b: Friend; hers: number; his: number }> {
  const w = await groupWorld(t, { rules: { homeThingsApart: true } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'hh_stronghold', index: 100 });
  await settle(300);
  await enter(w, MANOR, a, b);
  const hers = await drop(a), his = await drop(b);
  await settle(200);
  return { w, a, b, hers, his };
}

test('the party begins and ends inside: the guest\'s screen changes over, the owner\'s does not', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  assert.deepEqual([screen(a), screen(b)], [[hers], [his]]);
  w.party(a, b);
  await sees(b, [hers, his], 'as a guest');
  const gift = await drop(b);
  await sees(a, [hers, gift], 'the gift');
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [his, gift], 'parted');
  assert.deepEqual(screen(a), [hers, gift]);
  assert.equal(Object.keys((await docOf(w)).placed).length, 3, 'nothing lost, nothing twice');
  assert.deepEqual([await take(a, gift), await take(b, gift), await take(b, his)], ['ok', 'gone', 'ok']);
});

test('what the simulator put there is everybody\'s, before, during and after', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  const lamp = await drop({ c: w.peer } as Friend);
  await sees(a, [hers, lamp], 'the lamp');
  w.party(a, b);
  await sees(b, [hers, his, lamp], 'as a guest');
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [his, lamp], 'parted');
  assert.deepEqual(screen(a), [hers, lamp]);
});

test('the owner leaves the game with a guest inside: the guest is among their own things', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  w.party(b, a);
  await sees(b, [hers, his], 'as a guest');
  a.c.close();
  await sees(b, [his], 'the owner is gone');
  const back = await w.join('Avis', true);
  await sees(b, [hers, his], 'and back, elsewhere');
  assert.equal(hostOf(w, b), back.charId);
});

test('the party ends while the guest is out of the house: at the next visit the host\'s things are gone from the page', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  w.party(a, b);
  await sees(b, [hers, his], 'as a guest');
  await enter(w, '0,0', b);
  w.server.social.partyLeave(b.me.accountKey);
  await until(() => hostOf(w, b) === undefined, 'nobody\'s guest');
  await enter(w, MANOR, b);
  await sees(b, [his], 'come back alone');
});

test('both reach for one thing as they part: one of them gets it, whichever way it falls', async (t) => {
  const { w, a, b } = await manor(t);
  for (let i = 0; i < 6; i++) {
    together(w, a, b);
    await until(() => hostOf(w, b) === a.charId, 'a guest');
    const thing = await drop(b), before = Object.keys((await docOf(w)).placed).length;
    const asks = [take(b, thing), take(a, thing)];
    setTimeout(() => w.server.social.partyLeave(b.me.accountKey), i * 2); // before, amid and after the server hears them
    const got = await Promise.all(asks);
    assert.equal(got.filter((r) => r === 'ok').length, 1, `round ${i}: ${got.join()}`);
    assert.equal(Object.keys((await docOf(w)).placed).length, before - 1);
    await until(() => hostOf(w, b) === undefined, 'parted');
  }
});

test('laid down as they part: whoever laid it down sees it either way, the host only what came before; it is taken once', async (t) => {
  const { w, a, b } = await manor(t);
  for (let i = 0; i < 4; i++) {
    together(w, a, b);
    await until(() => hostOf(w, b) === a.charId, 'a guest');
    const laid = drop(b);
    setTimeout(() => w.server.social.partyLeave(b.me.accountKey), i * 2); // before, amid and after the server hears them
    const thing = await laid;
    await until(() => hostOf(w, b) === undefined, 'parted');
    await until(() => screen(b).includes(thing), `round ${i}: on their own screen`);
    await settle(200);
    const asGuest = (await docOf(w)).homesBy?.[`n:${thing}`] === b.charId;
    assert.equal(screen(a).includes(thing), asGuest, `round ${i}: the host's`);
    const got = [await take(a, thing), await take(b, thing)];
    assert.deepEqual(got, asGuest ? ['ok', 'gone'] : ['gone', 'ok'], `round ${i}`);
  }
});

test('the factor\'s estate: the party parts inside, and each is among their own things', async (t) => {
  const { w, a, b } = await manor(t);
  a.c.sendEvent('JournalEntry', { questId: 'co_estate', index: 50 });
  await settle(300);
  w.party(b, a);
  await enter(w, ESTATE, a, b);
  const hers = await drop(a, ESTATE);
  await sees(b, [hers], 'as a guest', ESTATE);
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [], 'parted', ESTATE);
  assert.deepEqual(screen(a, ESTATE), [hers]);
});

test('what a guest laid down is in their own world as well, and is taken once', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  const c = await w.join('Cael');
  await enter(w, MANOR, c);
  w.party(a, b);
  await sees(b, [hers, his], 'as a guest');
  const letter = await drop(b, MANOR, 'bk_a_letter'), ring = await drop(b, MANOR, 'ring_keley'), bottle = await drop(b);
  await sees(a, [hers, letter, ring, bottle], 'the host');
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [his, letter, ring, bottle], 'parted');
  assert.deepEqual([screen(a), screen(c)], [[hers, letter, ring, bottle], []]);
  const both = await Promise.all([take(a, letter), take(b, letter)]); // from two worlds
  assert.deepEqual(both.sort(), ['gone', 'ok']);
  assert.deepEqual([await take(c, ring), await take(b, ring)], ['gone', 'ok']);
  await sees(a, [hers, bottle], 'both are gone from the host');
  await sees(b, [his, bottle], 'and from the guest');
  assert.deepEqual((await docOf(w)).homesBy, { [`n:${bottle}`]: b.charId });
});

test('the host takes it while the guest is out: it is gone at their next visit', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  w.party(a, b);
  await sees(b, [hers, his], 'as a guest');
  const letter = await drop(b), ring = await drop(b);
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [his, letter, ring], 'parted');
  await enter(w, '0,0', b);
  assert.equal(await take(a, letter), 'ok');
  await enter(w, MANOR, b);
  await sees(b, [his, ring], 'the host was first');
  assert.equal(await take(b, letter), 'gone');
});

test('in the house of a third player whoever laid it down sees it and may take it, their host and the other guests do not', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  const c = await w.join('Cael'), d = await w.join('Dral');
  c.c.sendEvent('JournalEntry', { questId: 'hh_stronghold', index: 100 });
  await settle(300);
  await enter(w, MANOR, c, d);
  const theirs = await drop(c);
  w.party(a, b);
  await sees(b, [hers, his], 'Avis\'s guest');
  const gift = await drop(b);
  w.server.social.partyLeave(b.me.accountKey);
  await sees(b, [his, gift], 'parted');
  w.party(c, b, d);
  await sees(b, [his, theirs, gift].sort((x, y) => x - y), 'Cael\'s guest');
  await sees(d, [theirs], 'Cael\'s other guest');
  assert.deepEqual([screen(a), screen(c)], [[hers, gift], [theirs]]);
  assert.deepEqual([await take(d, gift), await take(c, gift), await take(b, gift)], ['gone', 'gone', 'ok']);
  await sees(a, [hers], 'it is gone from the host it was given to');
});

test('a visitor to the house of whoever laid it down elsewhere sees it there, and may not take it', async (t) => {
  const { w, a, b, hers, his } = await manor(t);
  const d = await w.join('Dral');
  await enter(w, MANOR, d);
  w.party(a, b);
  await sees(b, [hers, his], 'as a guest');
  const gift = await drop(b);
  w.server.social.partyLeave(b.me.accountKey);
  b.c.sendEvent('JournalEntry', { questId: 'hh_stronghold', index: 100 }); // they have built one of their own since
  await settle(300);
  w.party(b, d);
  await sees(d, [his, gift], 'Brannoc\'s visitor');
  assert.equal(await take(d, gift), 'guest');
  assert.equal(await take(b, gift), 'ok');
  await sees(d, [his], 'taken');
});

test('a guest who has nothing of their own there comes in alone, by a door that is open to them or a Mark: it lies there, and is theirs to take', async (t) => {
  const { w, a, hers, b } = await manor(t);
  const d = await w.join('Dral');
  w.party(a, d);
  await enter(w, MANOR, d);
  await sees(d, [hers], 'as a guest');
  const gift = await drop(d);
  w.server.social.partyLeave(d.me.accountKey);
  await enter(w, '0,0', d);
  await until(() => hostOf(w, d) === undefined, 'nobody\'s guest');
  await enter(w, MANOR, d);
  await sees(d, [gift], 'alone');
  assert.deepEqual([await take(b, gift), await take(d, gift)], ['gone', 'ok']);
  await sees(a, [hers], 'gone from the host');
});
