// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1841 on: TEN PEOPLE IN ONE SMALL ROOM, on the real server with the retail tables. Whoever attacks on sight
// and carries something a quest asks for (Dagoth Vemyn with Sunder, the lich with the Mazed Band, ...) is struck down by ten at
// once, and ten open the same body in the same instant; three empty one chest; ten grab the one thing on the table, and the one
// thing somebody dropped. Counted for each: how often they got each thing. Skips without the retail masters.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] ../ci/capped.sh 4 -- npx tsx --test test/roomoften1841.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import type { Tools } from './hostile';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Ref = { index: number; file: number; key: string; cell: string };
type Holder = { id: string; r: Ref; items: { id: string; n: number }[]; fixed: Set<string> };
const bosses: Holder[] = [], chests: Holder[] = [], loose: { id: string; r: Ref }[] = [];
let world: HostileWorld, quest: Set<string>, pos: Record<string, Record<string, [number, number, number]>>, carriers: Record<string, string[]>;
const souls: Soul[] = [];
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const evs = (u: { c: Soul['c'] }, name: string): J[] => u.c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
/** `ms` of this process's own running time: server, simulator and players share it, and while it stands still (the shared test memory is full: 4.5 s at a
 *  time were seen) nobody could have answered. By the wall clock an answer already on its way read as none: "the kill did not count". */
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = Date.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = Date.now(); left -= Math.min(n - t, 100); t = n; } return true; };

before(async () => {
  if (!MW) return;
  const tables = process.env.OMW_TABLES || tmpDir('room-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const holds = new Map<string, { type: string; items: { id: string; n: number }[] }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (!['NPC_', 'CREA', 'CONT'].includes(r.type)) continue;
    holds.set(id, { type: r.type, items: r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) })) });
  }
  const json = <T>(f: string): T => JSON.parse(readFileSync(join(tables, f), 'utf8')) as T;
  const ct = json<{ questItems: string[]; questCarriers: Record<string, string[]>; questContainers: Record<string, string[]> }>('content-table.json');
  quest = new Set(ct.questItems); carriers = ct.questCarriers;
  pos = json('ref-positions.json');
  const { refsById } = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]> } }>('scan-quests')).load(files);
  const refOf = (id: string): Ref | undefined => {
    const p = refsById.get(id)?.[0];
    if (!p) return undefined;
    const [, index, file] = p.refKey.split(':');
    return { index: Number(index), file: Number(file) + 1, key: `c:${index}:${Number(file) + 1}`, cell: p.cell };
  };
  const holder = (id: string): Holder | undefined => {
    const r = refOf(id), h = holds.get(id), one = new Map<string, number>();
    for (const i of h?.items ?? []) if (!levelled.has(i.id)) one.set(i.id, (one.get(i.id) ?? 0) + i.n);
    return r && one.size ? { id, r, items: [...one].map(([i, n]) => ({ id: i, n })), fixed: new Set(one.keys()) } : undefined;
  };
  const indoors = (r: Ref): boolean => !/^-?\d+,-?\d+$/.test(r.cell) && r.cell !== 'toddtest'; // no player gets there
  for (const id of Object.keys(ct.questCarriers)) if ((fights.get(id) ?? 30) >= 80) { const h = holder(id); if (h && indoors(h.r)) bosses.push(h); }
  for (const id of Object.keys(ct.questContainers)) { const h = holder(id); if (h && indoors(h.r)) chests.push(h); }
  for (const id of quest) { const r = holds.has(id) ? undefined : refOf(id); if (r && indoors(r)) loose.push({ id, r }); }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true, questCorpseLootSeconds: 1 },
    // ten bots go through a hundred rooms in two minutes: no player does
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000 } });
  await world.start();
  await Promise.all(Array.from({ length: 10 }, async (_, i) => { const u = new Soul(world, `Hand${String.fromCharCode(65 + i)}`); souls.push(u); await u.create('Balmora, Caius Cosades\' House'); u.awake(); }));
});
after(async () => { for (const u of souls) u.c.close(); await world?.stop(); });

/** Beside it: where the content files stand it, or anywhere in the room for who walks about. */
const enter = async (who: Soul[], r: Ref): Promise<void> => {
  const at = pos[r.cell]?.[`c:${r.index}:${r.file - 1}`] ?? Object.values(pos[r.cell] ?? {})[0] ?? [0, 0, 0];
  for (const u of who) { u.cell = r.cell; u.c.sendCellChange(r.cell, at[0], at[1], at[2]); }
  await Promise.all(who.map((u) => fence(u.c)));
  for (const u of who) u.awake();
};
const epochAt = async (cell: string): Promise<number> => {
  const c = world.peer;
  if (world.server.world.holderOf(cell) !== c.playerId) { c.sendCellChange(cell, 0, 0, 0); assert.ok(await until(() => world.server.world.holderOf(cell) === c.playerId), `the peer holds ${cell}`); await fence(c); }
  return ([...c.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
};
let op = 0, deaths = 0;
/** Asks for a thing out of a body or a chest; how it was answered comes later (`got`). */
const ask = (u: Soul, r: Ref, i: { id: string; n: number }): number => { u.c.sendEvent('ContainerOpRequest', { ref: wire(r), cellKey: r.cell, opId: ++op, op: 'take', itemId: i.id, n: i.n }); return op; };
const answerOf = (u: Soul, id: number, name = 'ContainerOpResult'): J | undefined => evs(u, name).find((e) => e['opId'] === id);
/** Every one of `who` opens it and grabs everything, twice over, in the same instant: per person, how many of each they were given. */
async function grab(who: Soul[], h: Holder, contents: { id: string; n: number }[]): Promise<Map<string, number>[]> {
  const asked = who.map(() => [] as { id: string; n: number; op: number }[]);
  for (const round of [0, 1]) for (const [k, u] of who.entries()) {
    if (round === 0) u.c.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents });
    for (const i of h.items) asked[k]!.push({ ...i, op: ask(u, h.r, i) });
  }
  await Promise.all(who.map((u, k) => until(() => asked[k]!.every((a) => answerOf(u, a.op) !== undefined), 10_000)));
  return who.map((u, k) => {
    const m = new Map<string, number>();
    for (const a of asked[k]!) { const r = answerOf(u, a.op); if (r === undefined) m.set(`${a.id} UNANSWERED`, 1); else if (r['ok'] === true) m.set(a.id, (m.get(a.id) ?? 0) + a.n); }
    return m;
  });
}
const add = (m: Map<string, number>, id: string, n: number): void => { m.set(id, (m.get(id) ?? 0) + n); };
const paid = (u: Soul, m: Map<string, number>): void => { for (const e of evs(u, 'AdminGive')) add(m, lc(e['recordId']), e['count'] as number); };

test('finding 1841: ten strike down whoever carries a quest\'s thing and open the body in one instant: everybody has each thing once', { skip }, async () => {
  const wrong: string[] = [];
  assert.ok(bosses.length > 20, `${bosses.length} of them`);
  for (const h of bosses) {
    for (const u of souls) u.c.inbox.events.length = 0;
    await enter(souls, h.r);
    const epoch = await epochAt(h.r.cell);
    world.peer.sendEvent('ActorDeath', { ref: wire(h.r), cellKey: h.r.cell, epoch, deathNo: ++deaths, killedRecordId: h.id, killerPlayerId: souls[0]!.id, hitters: souls.map((u) => u.id) });
    world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items });
    await fence(world.peer);
    // Somebody a quest's script brings in: the simulator is asked for the killers' own body (finding 780), and answers.
    for (const e of evs({ c: world.peer }, 'ContainerSeedAsk')) if (e['cellKey'] === h.r.cell && e['corpse'] !== undefined) world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, corpse: e['corpse'] as number, contents: h.items });
    world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
    await fence(world.peer);
    const quick = souls.slice(0, 7), slow = souls.slice(7); // three are still fighting the next one
    const had = await grab(quick, h, []);
    await nap(1300); // the grace: what a quest needs is handed to whoever has not picked it up
    const late = await grab(slow, h, []);
    await Promise.all(souls.map((u) => fence(u.c)));
    for (const [k, u] of [...quick, ...slow].entries()) {
      const m = k < 7 ? had[k]! : late[k - 7]!;
      paid(u, m);
      for (const i of h.items) if ((m.get(i.id) ?? 0) !== i.n) wrong.push(`${h.id} (${h.r.cell}) ${k < 7 ? 'quick' : 'slow'} ${k}: ${i.id} ${m.get(i.id) ?? 0} for ${i.n}${m.has(`${i.id} UNANSWERED`) ? ', unanswered' : ''}`);
    }
  }
  console.log(`# bosses: ${bosses.length}, wrong: ${wrong.length}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.${wrong.length}.txt`, wrong.join('\n'));
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});

test('finding 1841: three at one chest, and nobody has looked into it before', { skip }, async () => {
  const wrong: string[] = [], three = souls.slice(0, 3); let locked = 0;
  for (const h of chests) {
    for (const u of souls) u.c.inbox.events.length = 0;
    await enter(three, h.r); await epochAt(h.r.cell);
    const seed = (async () => { // the simulator says what is in it when it is asked
      const asked = await until(() => evs({ c: world.peer }, 'ContainerSeedAsk').some((e) => e['cellKey'] === h.r.cell), 3000);
      if (asked) world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items });
    })();
    const had = await grab(three, h, h.items);
    await seed;
    if (three.every((u) => evs(u, 'ContainerOpResult').every((e) => e['reason'] === 'locked'))) { locked++; continue; } // no key: right
    for (const [k, m] of had.entries()) for (const i of h.items) if ((m.get(i.id) ?? 0) !== i.n) wrong.push(`${h.id} (${h.r.cell}) ${k}: ${i.id} ${m.get(i.id) ?? 0} for ${i.n} ${JSON.stringify(evs(three[k]!, 'ContainerOpResult')[0])}`);
    world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  }
  console.log(`# chests: ${chests.length}, locked: ${locked}, wrong: ${wrong.length}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.${wrong.length}.txt`, wrong.join('\n'));
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});

test('finding 1841: ten hands for the one thing on the table: each their own; for the one thing somebody dropped: one hand has it', { skip }, async () => {
  const wrong: string[] = [];
  let hidden = 0;
  const all = async (r: J, cell: string): Promise<number[]> => {
    const ids = souls.map((u) => [0, 1].map(() => { u.c.sendEvent('ObjectTakeRequest', { ...r, cellKey: cell, opId: ++op }); return op; }));
    await Promise.all(souls.map((u, k) => until(() => ids[k]!.every((i) => answerOf(u, i, 'ObjectTakeResult')), 10_000)));
    return souls.map((u, k) => ids[k]!.filter((i) => answerOf(u, i, 'ObjectTakeResult')?.['ok'] === true).length);
  };
  for (const { id, r } of loose) {
    for (const u of souls) u.c.inbox.events.length = 0;
    await enter(souls, r);
    const got = await all({ ref: wire(r), itemId: id, n: 1 }, r.cell);
    if (souls.every((u) => evs(u, 'ObjectTakeResult').every((e) => e['reason'] === 'absent_in_phase'))) hidden++; // a quest puts it there: not theirs yet
    else if (got.some((n) => n !== 1)) wrong.push(`${id} (${r.cell}): ${got.join(' ')}`);
  }
  const u = souls[0]!, cell = u.cell, p = u.me.pose!;
  for (let i = 0; i < 20; i++) {
    for (const s of souls) s.c.inbox.events.length = 0;
    u.c.sendEvent('ObjectSpawnRequest', { tempId: 9000 + i, recordId: 'gold_001', cellKey: cell, x: p.x, y: p.y, z: p.z, rotZ: 0, count: 1 });
    const seen = (s: Soul): J | undefined => evs(s, 'ObjectPlace').at(-1);
    if (!await until(() => souls.every((s) => seen(s) !== undefined), 5000)) { wrong.push(`the drop ${i} is not seen by all`); continue; }
    const got = await all({ net: (seen(u)!['net'] ?? seen(u)!['netId']) as number }, cell);
    if (got.reduce((a, b) => a + b, 0) !== 1) wrong.push(`the drop ${i}: ${got.join(' ')}`);
  }
  console.log(`# loose: ${loose.length}, not there yet: ${hidden}, wrong: ${wrong.length}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.${wrong.length}.txt`, wrong.join('\n'));
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});
