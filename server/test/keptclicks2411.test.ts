// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2411 and 2412: a click on a loose thing asks the server first, and the server wrote the thing down as taken, also when
// its script then did nothing with the click. The Dwemer puzzle box, clicked before Caius has sent anybody for it, was gone for good, and the
// main quest with it; the ash mask of Gnisis gave its blessing once.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { contentRef, eventsOf, groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';
import { takeLeft } from '../src/core/opentakes';
import type { Player } from '../src/core/players';
import { frame, newWorld, nextMove, parse, play, rng } from './scriptplay';

type Placed = Map<string, { id: string; cell?: string }>;
type Row = { id: string; from?: [string, number, number]; asks?: [string, number] };
const MW = process.env['OMW_MWDATA'] ?? join(import.meta.dirname, '..', '..', 'play', 'mwdata');
const skip = !existsSync(`${MW}/Bloodmoon.esm`) && 'no retail data';
const scan = async () => await import('../tools/scan-quests.mjs' as string) as {
  LOOSE_KINDS: Set<string>;
  keptClicks: (placed: Placed, kinds: Map<string, string>, scripts: Map<string, string>, attached: Map<string, string[]>) => Record<string, Record<string, Row>>;
  load: (files: string[]) => { placed: Placed; kinds: Map<string, string>; scripts: Map<string, string>; attached: Map<string, string[]> };
};
const retail = async () => (await scan()).load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`));

test('finding 2411: the scan lists a loose thing whose script asks for the click and never hands it on', async () => {
  const { keptClicks } = await scan();
  const scripts = new Map([
    ['keeps', 'begin keeps\nif ( OnActivate == 1 )\n\treturn ; Activate\nendif\nend'],
    ['hands', 'begin hands\nif ( OnActivate == 1 )\n\tActivate\nendif\nend'],
    ['none', 'begin none\nshort x\nend'],
  ]);
  const attached = new Map([['keeps', ['mask', 'lever', 'book']], ['hands', ['ring']], ['none', ['cup']]]);
  const kinds = new Map([['mask', 'MISC'], ['lever', 'ACTI'], ['book', 'BOOK'], ['ring', 'CLOT'], ['cup', 'MISC']]);
  const placed: Placed = new Map(['mask', 'lever', 'ring', 'book', 'cup'].map((id, i) => [`c:${i}:0`, { id, cell: 'a room' }]));
  assert.deepEqual(keptClicks(placed, kinds, scripts, attached), { 'a room': { 'c:0:0': { id: 'mask' } } });
});

test('findings 2411, 2412: every loose thing of the game that asks for the click, played: those that can keep it are the listed ones', { skip }, async () => {
  const { keptClicks, LOOSE_KINDS } = await scan();
  const db = await retail();
  const listed = new Map(Object.values(keptClicks(db.placed, db.kinds, db.scripts, db.attached)).flatMap((r) => Object.values(r)).map((r) => [r.id, r]));
  const lying = new Set([...db.placed.values()].map((p) => String(p.id).toLowerCase()));
  const keeps = new Set<string>();
  let played = 0;
  for (const [sid, text] of db.scripts) {
    const on = (db.attached.get(sid) ?? []).map((x) => x.toLowerCase()).filter((x) => LOOSE_KINDS.has(db.kinds.get(x) ?? '') && lying.has(x));
    if (on.length === 0 || !/onactivate/i.test(text.replace(/;.*/g, ''))) continue;
    played++;
    const s = parse(sid, text);
    for (let seed = 1; seed <= 150; seed++) {
      const r = rng(seed * 7919), w = newWorld(), own = new Map<string, number>();
      // Any life up to the click, but without one: what it does to a thing that was never touched.
      for (let i = Math.floor(r() * 12); i > 0; i--) { const m = nextMove(s, w, r, new Set()); if (m.t !== 'event') play(s, own, w, m); }
      frame(s, own, w);
      if (w.shown.get('self') === false) continue; // nobody can click it
      const from = w.log.length;
      w.events.add('onactivate');
      frame(s, own, w);
      if (!w.log.slice(from).some((l) => /^activate\b/.test(l))) { for (const x of on) keeps.add(x); break; }
    }
  }
  assert.ok(played > 20, `${played} scripts`);
  assert.deepEqual([...keeps].sort(), [...listed.keys()].sort());
  assert.deepEqual([...listed.values()].filter((r) => r.from || r.asks).sort((a, b) => a.id.localeCompare(b.id)),
    [{ id: 'artifact_bittercup_01', asks: ['tg_bitterbribe', 25] }, { id: 'misc_dwrv_ark_cube00', from: ['a1_2_antabolisinformant', 1, 7] }]);
});

test('finding 2412: the script of the box: nothing before stage 1, from then on the box and stage 7', { skip }, async () => {
  const db = await retail();
  const s = parse('dwemer_box', db.scripts.get('dwemer_box')!);
  for (const [stage, takes] of [[0, false], [1, true], [5, true], [10, true]] as const) {
    const w = newWorld(), own = new Map<string, number>();
    if (stage) w.journal.set('a1_2_antabolisinformant', stage);
    w.events.add('onactivate');
    frame(s, own, w);
    assert.equal(w.log.some((l) => /^activate\b/.test(l)), takes, `stage ${stage}`);
    if (takes) assert.ok((w.journal.get('a1_2_antabolisinformant') ?? 0) >= 7);
  }
});

// ------------------------------------------------------------------ on the real server
const Q = 'a1_2_antabolisinformant', BOX = 'misc_dwrv_ark_cube00', CUP = 'artifact_bittercup_01', ROOM = 'cells of hollow hand';
const AT = 77, MASK = 78, CUPAT = 79;
const TABLES = { // Morrowind.esm is the scan's file 0 and the world's file 1
  'kept-clicks.json': { [ROOM]: { [`c:${AT}:0`]: { id: BOX, from: [Q, 1, 7] }, [`c:${MASK}:0`]: { id: 'misc_mask' }, [`c:${CUPAT}:0`]: { id: CUP, asks: ['tg_bitterbribe', 25] } } },
  'script-classes.json': { dwemer_box: { run: 'client', why: ['journal'], attachedTo: [BOX], analysis: { onActivate: true } } },
};
/** A page: what its pack holds, and the script of the box as the game runs it. */
interface Page { f: Friend; pack: Map<string, number>; stage: number }
let op = 0;

async function world(t: TestContext, on: boolean, again?: string, mended = true): Promise<GroupWorld> {
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, undefined, TABLES, again);
  if (!mended) { w.server.world.keptClick = undefined; w.server.world.keptClickOf = undefined; }
  return w;
}
const declare = (p: Page): void => p.f.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, ...[...p.pack].filter(([, n]) => n > 0).map(([id, n]) => ({ id, n }))], isrc: 1 });
const stage = async (w: GroupWorld, p: Page, v: number): Promise<void> => {
  p.stage = Math.max(p.stage, v);
  p.f.c.sendEvent('JournalEntry', { questId: 'A1_2_AntabolisInformant', index: v });
  await until(() => Object.entries(w.server.playerStore.getCached(p.f.charId)?.journal ?? {}).some(([q, i]) => q.toLowerCase() === Q && i >= v), `stage ${v}`);
};
async function page(w: GroupWorld, name: string, old?: Page): Promise<Page> {
  const p: Page = { f: await w.join(name, old !== undefined), pack: new Map(old?.pack), stage: old?.stage ?? 0 };
  declare(p);
  return p;
}
const leave = async (w: GroupWorld, p: Page): Promise<void> => { p.f.c.close(); await until(() => !w.server.roster.inWorld().some((x) => x.charId === p.f.charId), 'gone'); };
/** Walks out and in: which of the three things is there. */
async function look(w: GroupWorld, p: Page): Promise<number[]> {
  if (p.f.me.cellKey === ROOM) await w.walk(p.f, '0,0');
  p.f.c.inbox.events.length = 0;
  p.f.c.sendCellChange(ROOM, 0, 0, 0);
  const v = (await p.f.c.waitEvent('WorldCellState', (x) => (x as { cellKey: string }).cellKey === ROOM)).value as { deleted?: unknown };
  const gone = JSON.stringify(v.deleted ?? []);
  return [AT, MASK, CUPAT].filter((i) => !new RegExp(`\\b${i}\\b`).test(gone));
}
/** A click. The answer, and what the box's script does with it: 'took', or 'nothing'. */
async function click(w: GroupWorld, p: Page, what: { ref?: number; net?: number }, id = BOX): Promise<string> {
  const opId = ++op;
  p.f.c.sendEvent('ObjectTakeRequest', { opId, cellKey: ROOM, itemId: id, n: 1, ...(what.ref !== undefined ? { ref: contentRef(what.ref) } : { net: what.net }) });
  await settle(350);
  const a = eventsOf(p.f.c, 'ObjectTakeResult').find((x) => x['opId'] === opId);
  if (!a) return 'nothing';
  if (a['ok'] !== true) return String(a['reason']);
  if (id !== BOX || p.stage < 1) return 'nothing';
  await stage(w, p, 7);
  p.pack.set(BOX, (p.pack.get(BOX) ?? 0) + 1);
  p.f.c.sendEvent('PlayerItemAcquired', { id: BOX, n: 1 });
  declare(p);
  await settle(150);
  return 'took';
}
/** Eleven seconds later the page declares its pack. */
const later = async (p: Page): Promise<void> => { for (const o of p.f.me.openTakes ?? []) o.at -= 11_000; declare(p); await settle(150); };
const drop = async (p: Page): Promise<number> => {
  p.pack.set(BOX, (p.pack.get(BOX) ?? 0) - 1);
  const tempId = ++op;
  p.f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: BOX, cellKey: ROOM, x: 10, y: 10, z: 0, rotZ: 0, count: 1 });
  const net = ((await p.f.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  declare(p);
  await settle(150);
  return net;
};
const lies = (w: GroupWorld, net: number): boolean => JSON.stringify((w.server.world as unknown as { cells: { getCached(k: string): { placed: unknown } } }).cells.getCached(ROOM).placed).includes(`"netId":${net}`);

for (const on of [true, false]) {
  const how = `script classes ${on ? 'on' : 'off'}`;
  test(`finding 2412 (${how}): alone and too early: clicked twice, a while, a new login, a restart; sent for it, it is there, once`, async (t) => {
    let w = await world(t, on);
    let a = await page(w, 'Early');
    assert.ok((await look(w, a)).includes(AT));
    assert.equal(await click(w, a, { ref: AT }), 'nothing');
    await later(a);
    assert.equal(await click(w, a, { ref: AT }), 'nothing', 'and no "somebody got there first"');
    assert.ok((await look(w, a)).includes(AT), 'out and in');
    await leave(w, a);
    a = await page(w, 'Early', a);
    assert.ok((await look(w, a)).includes(AT), 'a new login');
    await leave(w, a);
    await w.stop();
    w = await world(t, on, w.dataDir);
    a = await page(w, 'Early', a);
    assert.ok((await look(w, a)).includes(AT), 'the server started again');
    await stage(w, a, 1);
    assert.equal(await click(w, a, { ref: AT }), 'took');
    assert.equal(await click(w, a, { ref: AT }), 'gone', 'once');
    await later(a);
    assert.ok(!(await look(w, a)).includes(AT));
    a.pack.clear(); // sold, or put into a chest
    declare(a);
    await leave(w, a);
    a = await page(w, 'Early', a);
    assert.ok(!(await look(w, a)).includes(AT), 'and no second one after it left the pack');
  });

  test(`finding 2412 (${how}): the box I put down, clicked by a friend who is not on the quest, stays and I take it back`, async (t) => {
    const w = await world(t, on);
    const a = await page(w, 'Leader'), b = await page(w, 'Friend');
    w.party(a.f, b.f);
    await look(w, a); await look(w, b);
    await stage(w, a, 1);
    assert.equal(await click(w, a, { ref: AT }), 'took');
    b.stage = 0; // no word of the quest has reached this one's own journal
    w.server.world.stageAt = ((was) => (c: string, q: string) => (c === b.f.charId ? 0 : was!(c, q)))(w.server.world.stageAt);
    const net = await drop(a);
    assert.equal(await click(w, b, { net }), 'nothing');
    assert.ok(lies(w, net), 'it lies where it was');
    assert.equal(await click(w, a, { net }), 'took');
    assert.ok(!lies(w, net));
    assert.equal(a.pack.get(BOX), 1);
  });

  test(`finding 2412 (${how}): a stranger before me and after me, and two at the same moment: one for each`, async (t) => {
    const w = await world(t, on);
    const s = await page(w, 'Stranger'), a = await page(w, 'Me'), z = await page(w, 'Latecomer');
    for (const p of [s, a, z]) { await look(w, p); await stage(w, p, 1); }
    assert.equal(await click(w, s, { ref: AT }), 'took');
    assert.deepEqual(await Promise.all([click(w, a, { ref: AT }), click(w, z, { ref: AT })]), ['took', 'took']);
    assert.deepEqual([s, a, z].map((p) => p.pack.get(BOX)), [1, 1, 1]);
    const net = await drop(s);
    const got = await Promise.all([click(w, a, { net }), click(w, z, { net })]);
    assert.deepEqual(got.sort(), ['gone', 'took'], 'the one that lies there goes to one of them');
    assert.equal([s, a, z].reduce((n, p) => n + (p.pack.get(BOX) ?? 0), 0), 3);
  });
}

test('finding 2412: a character of the build before: a box written down and never held is there again, once; one really taken is not', async (t) => {
  let w = await world(t, true, undefined, false); // as the build before writes it
  let lost = await page(w, 'Lost'), sold = await page(w, 'Sold');
  await look(w, lost); await look(w, sold);
  assert.equal(await click(w, lost, { ref: AT }), 'nothing');
  assert.equal(await click(w, lost, { ref: MASK }, 'misc_mask'), 'nothing');
  await later(lost);
  assert.deepEqual(await look(w, lost), [CUPAT], 'the fault: neither the box nor the mask');
  await stage(w, sold, 1);
  assert.equal(await click(w, sold, { ref: AT }), 'took');
  await later(sold);
  sold.pack.clear(); declare(sold);
  await stage(w, lost, 5); // Hasphat has sent them for it
  await leave(w, lost); await leave(w, sold);
  await w.stop();
  w = await world(t, true, w.dataDir);
  lost = await page(w, 'Lost', lost); sold = await page(w, 'Sold', sold);
  assert.deepEqual(await look(w, lost), [AT, MASK, CUPAT]);
  assert.ok(!(await look(w, sold)).includes(AT), 'who took it and sold it gets no second');
  assert.equal(await click(w, lost, { ref: AT }), 'took');
  await later(lost);
  lost.pack.clear(); declare(lost);
  assert.ok(!(await look(w, lost)).includes(AT), 'once');
});

test('finding 2411: the mask answers every click and stays', async (t) => {
  const w = await world(t, true);
  const a = await page(w, 'Pilgrim');
  await look(w, a);
  for (let i = 0; i < 2; i++) {
    const opId = ++op;
    a.f.c.sendEvent('ObjectTakeRequest', { opId, cellKey: ROOM, itemId: 'misc_mask', n: 1, ref: contentRef(MASK) });
    assert.equal(((await a.f.c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok, true, 'its script gets the click');
  }
  assert.ok((await look(w, a)).includes(MASK));
});

test('finding 2411: the Bitter Cup asks first: a page closed on the open question, however late, has not taken it; who drank or took it has', async (t) => {
  const w = await world(t, true);
  let a = await page(w, 'Asked');
  await look(w, a);
  const cup = async (): Promise<void> => { a.f.c.sendEvent('ObjectTakeRequest', { opId: ++op, cellKey: ROOM, itemId: CUP, n: 1, ref: contentRef(CUPAT) }); await settle(200); await later(a); };
  await cup();
  await leave(w, a);
  a = await page(w, 'Asked', a);
  assert.ok((await look(w, a)).includes(CUPAT), 'not answered');
  await cup();
  a.f.c.sendEvent('JournalEntry', { questId: 'TG_BitterBribe', index: 25 });
  await until(() => Object.values(w.server.playerStore.getCached(a.f.charId)?.journal ?? {}).includes(25), 'drunk');
  await leave(w, a);
  a = await page(w, 'Asked', a);
  assert.ok(!(await look(w, a)).includes(CUPAT), 'drunk');
  let b = await page(w, 'Took');
  await look(w, b);
  b.f.c.sendEvent('ObjectTakeRequest', { opId: ++op, cellKey: ROOM, itemId: CUP, n: 1, ref: contentRef(CUPAT) });
  await settle(200);
  b.pack.set(CUP, 1);
  b.f.c.sendEvent('PlayerItemAcquired', { id: CUP, n: 1 });
  declare(b);
  await settle(200);
  await leave(w, b);
  b = await page(w, 'Took', b);
  assert.ok(!(await look(w, b)).includes(CUPAT), 'taken');
});

/** Picked up with the inventory open: it is in the pack before the server is asked. */
const inPack = async (p: Page, ref: number, id: string): Promise<{ ok: boolean }> => {
  const opId = ++op;
  p.f.c.sendEvent('ObjectTakeRequest', { opId, cellKey: ROOM, itemId: id, n: 1, native: true, ref: contentRef(ref) });
  return (await p.f.c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
};
test('finding 2411: the mask picked up with a window open goes out of the pack again, at every visit', async (t) => {
  const w = await world(t, true), a = await page(w, 'Pilgrim');
  for (let i = 0; i < 2; i++) {
    assert.ok((await look(w, a)).includes(MASK));
    assert.equal((await inPack(a, MASK, 'misc_mask')).ok, false);
  }
});

test('finding 2412: the box picked up with a window open: not before its script has given it; after that once', async (t) => {
  const w = await world(t, true), a = await page(w, 'Prober');
  for (const v of [0, 1]) {
    if (v) await stage(w, a, v);
    assert.ok((await look(w, a)).includes(AT));
    assert.equal((await inPack(a, AT, BOX)).ok, false, `stage ${v}`);
  }
  await stage(w, a, 7); // a friend's take, credited: the box is still there for this one
  assert.ok((await look(w, a)).includes(AT));
  assert.equal((await inPack(a, AT, BOX)).ok, true);
  assert.ok(!(await look(w, a)).includes(AT));
  assert.equal((await inPack(a, AT, BOX)).ok, false);
});

const askCup = async (p: Page): Promise<void> => { p.f.c.sendEvent('ObjectTakeRequest', { opId: ++op, cellKey: ROOM, itemId: CUP, n: 1, ref: contentRef(CUPAT) }); await settle(250); };
test('finding 2411: the Bitter Cup put down before any report of it is not in its place as well', async (t) => {
  const w = await world(t, true);
  let a = await page(w, 'Quick');
  await look(w, a);
  await askCup(a);
  const tempId = ++op;
  a.f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: CUP, cellKey: ROOM, x: 10, y: 10, z: 0, rotZ: 0, count: 1 });
  const net = ((await a.f.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  await later(a);
  await leave(w, a);
  a = await page(w, 'Quick', a);
  assert.ok(!(await look(w, a)).includes(CUPAT), 'one cup, not two');
  assert.ok(lies(w, net));
});

test('finding 2411: the Bitter Cup, its stage there already by a friend: a page closed on the open question has not taken it', async (t) => {
  const w = await world(t, true);
  let a = await page(w, 'Credited');
  await look(w, a);
  a.f.c.sendEvent('JournalEntry', { questId: 'TG_BitterBribe', index: 30 });
  await until(() => Object.values(w.server.playerStore.getCached(a.f.charId)?.journal ?? {}).includes(30), 'credited');
  await askCup(a);
  await leave(w, a);
  a = await page(w, 'Credited', a);
  assert.ok((await look(w, a)).includes(CUPAT));
});

test('finding 2411: what leaves the pack settles an open take only when the pack did not hold it before', () => {
  const p = { charId: 'x', openTakes: [{ id: 'Cup', n: 1, base: 1, at: 0, undo: () => {} }, { id: 'ring', n: 1, base: 0, at: 0, undo: () => {} }] } as unknown as Player;
  assert.equal(takeLeft(p, 'cup', 1), false, 'the old one');
  assert.equal(takeLeft(p, 'cup', 1), true, 'the new one');
  assert.deepEqual(p.openTakes?.map((o) => o.id), ['ring']);
});
