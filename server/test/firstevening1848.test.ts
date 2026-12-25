// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1848 on: A PUBLIC DUNGEON ON THE FIRST EVENING, seen from whoever comes last. Twenty strangers go one after another, three
// minutes (an hour and a half of the world's clock) apart, through the places a new player is sent to: Addamasartus, Arkngthand, Ulummusa and the
// Andrano tomb. The next is in the room before the last one leaves it. On the real server with the retail tables; the simulator is a stand-in.
// Each of them looks at every enemy (stands, lies there, gone), kills who stands, searches every body, opens every locked chest and door by hand (that the
// lock is whole for them is what the page is told; an ordinary lock is the page's to hold shut, phase/inventory.ts), disarms every trap, empties every chest and takes whatever lies about, and frees the slaves.
// Judged: each of the twenty finds what the first found. How many enemies still stand for each is printed: that is the respawn pace ([respawn]).
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] ../ci/capped.sh 4 -- npx tsx --test test/firstevening1848.test.ts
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
const PLACES = /^(addamasartus$|arkngthand|ulummusa$|andrano ancestral tomb$)/, PEOPLE = 20, HOURS = 1.5, HOME = 'Balmora, Caius Cosades\' House';
const LOOSE = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'BOOK', 'INGR', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA']);
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Item = { id: string; n: number };
type Thing = { id: string; type: string; key: string; cell: string; index: number; file: number; at: [number, number, number]; lock: number; trap: boolean; n: number; items: Item[]; hostile: boolean; slave: boolean };
const cells = new Map<string, Thing[]>();
let world: HostileWorld;
const wire = (r: Thing) => ({ __refnum: { index: r.index, contentFile: r.file } });
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = performance.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = performance.now(); left -= Math.min(n - t, 100); t = n; } return true; };

before(async () => {
  if (!MW) return;
  const tables = process.env.OMW_TABLES || tmpDir('evening-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const recs = new Map<string, { type: string; script: string; items: Item[] }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (['NPC_', 'CREA', 'CONT', 'DOOR'].includes(r.type) || LOOSE.has(r.type)) recs.set(id, { type: r.type, script: lc(zstr(sub(r, 'SCRI'))), items: r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) })) });
  }
  // The four places are the master file's own; no later file touches a thing in them.
  for (const r of readRecords(files[0]!)) {
    if (r.type !== 'CELL') continue;
    const cell = lc(zstr(r.subs.find(([k]) => k === 'NAME')![1]));
    if (!PLACES.test(cell)) continue;
    const here: Thing[] = []; let cur: Thing | undefined;
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') here.push(cur = { id: '', type: '', key: `c:${b.readUInt32LE(0)}:1`, cell, index: b.readUInt32LE(0), file: 1, at: [0, 0, 0], lock: 0, trap: false, n: 1, items: [], hostile: false, slave: false });
      else if (!cur) continue;
      else if (k === 'NAME') cur.id = lc(zstr(b));
      else if (k === 'FLTV') cur.lock = b.readInt32LE(0);
      else if (k === 'TNAM') cur.trap = true;
      else if (k === 'DATA' && b.length === 24) cur.at = [b.readFloatLE(0), b.readFloatLE(4), b.readFloatLE(8)];
    }
    for (const t of here) {
      const rec = recs.get(t.id), sum = new Map<string, number>();
      if (!rec) continue;
      t.type = rec.type; t.slave = rec.script === 'slavescript';
      t.hostile = !t.slave && ((rec.type === 'NPC_' && !t.id.startsWith('dead ')) || rec.type === 'CREA') && (fights.get(t.id) ?? 30) >= 70;
      for (const i of rec.items) if (!levelled.has(i.id)) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n);
      t.items = [...sum].map(([id, n]) => ({ id, n }));
      cells.set(cell, [...(cells.get(cell) ?? []), t]);
    }
  }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true, questCorpseLootSeconds: 1 }, ...(process.env.OMW_BUSY ? { respawn: { busyHours: Number(process.env.OMW_BUSY) } } : {}),
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000 } });
  await world.start();
});
after(async () => { await world?.stop(); });

const evs = (c: Soul['c'], name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
let op = 0, deaths = 0;
const epochAt = async (cell: string): Promise<number> => {
  const c = world.peer;
  if (world.server.world.holderOf(cell) !== c.playerId) { c.sendCellChange(cell, 0, 0, 0); assert.ok(await until(() => world.server.world.holderOf(cell) === c.playerId), `the peer holds ${cell}`); await fence(c); }
  return ([...c.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
};
/** The simulator does what it is asked: he stands up; this is what is in it. */
const obey = async (): Promise<void> => {
  await fence(world.peer);
  for (const e of world.peer.inbox.events.filter((x) => x.name === 'ActorRevive' || x.name === 'ContainerSeedAsk')) {
    const v = e.value as J, cell = v['cellKey'] as string, ref = (v['ref'] as { __refnum: { index: number } }).__refnum, h = cells.get(cell)?.find((x) => x.index === ref.index);
    if (e.name === 'ActorRevive') world.peer.sendEvent('ActorRevive', { ref: v['ref'] as never, cellKey: cell, epoch: await epochAt(cell) });
    else if (h) world.peer.sendEvent('ContainerOpen', { ref: v['ref'] as never, cellKey: cell, contents: h.items, ...(v['corpse'] !== undefined ? { corpse: v['corpse'] as number } : {}) });
  }
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ActorRevive' && e.name !== 'ContainerSeedAsk');
  await fence(world.peer);
};
const enter = async (u: Soul, cell: string): Promise<{ deaths: string[]; disabled: string[]; deleted: string[]; locks: J; doors: J; traps: J }> => {
  const at = cells.get(cell)!.find((t) => t.type === 'DOOR')?.at ?? [0, 0, 0], n = evs(u.c, 'WorldCellState').length;
  u.cell = cell;
  u.c.sendCellChange(cell, at[0], at[1], at[2]);
  assert.ok(await until(() => evs(u.c, 'WorldCellState').slice(n).some((e) => e['cellKey'] === cell)), `${u.name} is in ${cell}`);
  u.awake();
  const s = evs(u.c, 'WorldCellState').filter((e) => e['cellKey'] === cell).at(-1)!, list = (k: string): string[] => Array.isArray(s[k]) ? s[k] as string[] : [], map = (k: string): J => (s[k] ?? {}) as J;
  return { deaths: list('deaths'), disabled: list('disabled'), deleted: list('deleted'), locks: map('locks'), doors: map('doors'), traps: map('traps') };
};
/** Beside it, so that a hand reaches it. */
const beside = async (u: Soul, t: Thing): Promise<void> => { u.c.sendCellChange(t.cell, t.at[0], t.at[1], t.at[2]); await fence(u.c); u.awake(); };
/** Everything in it: what was given of each, and why the rest was refused. */
async function empty(u: Soul, t: Thing): Promise<{ got: Map<string, number>; no: string[] }> {
  u.c.sendEvent('ContainerOpen', { ref: wire(t), cellKey: t.cell, contents: t.items });
  await fence(u.c); await obey();
  const asked = t.items.map((i) => { u.c.sendEvent('ContainerOpRequest', { ref: wire(t), cellKey: t.cell, opId: ++op, op: 'take', itemId: i.id, n: i.n }); return { ...i, op }; });
  const of = (id: number): J | undefined => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === id);
  await until(() => asked.every((a) => of(a.op)), 5000);
  const got = new Map<string, number>(), no: string[] = [];
  for (const a of asked) if (of(a.op)?.['ok'] === true) { got.set(a.id, a.n); u.body.give(a.id, a.n); } else no.push(`${a.id}: ${String(of(a.op)?.['reason'] ?? 'no answer')}`);
  return { got, no };
}

test('finding 1848: twenty strangers one after another through the first dungeons: the last finds what the first found', { skip, timeout: 1_500_000 }, async () => {
  const wrong: string[] = [], rows: string[] = [];
  assert.equal(cells.size, 9, [...cells.keys()].join(', '));
  const stood = Array.from({ length: PEOPLE }, () => 0);
  let before: Soul | undefined;
  for (let k = 1; k <= PEOPLE; k++) {
    const u = new Soul(world, `Walker ${String.fromCharCode(64 + k)}`), bad = (s: string): void => { wrong.push(`${k}: ${s}`); };
    await u.create(HOME); u.awake();
    u.c.sendEvent('JournalEntry', { questId: 'A1_2_AntabolisInformant', index: 1 }); await fence(u.c); // sent for the puzzle box: its script hands a click on only from there (finding 2412)
    for (const [cell, things] of cells) {
      const early = before ?? u; // somebody is in the room when the simulator takes it
      { early.cell = cell; const d = things.find((t) => t.type === 'DOOR')!; early.c.sendCellChange(cell, d.at[0], d.at[1], d.at[2]); await fence(early.c); early.awake(); }
      await epochAt(cell); await obey();
      if (early === u) { u.go(HOME); await fence(u.c); }
      const s = await enter(u, cell), tally = { stands: 0, lies: 0, gone: 0 };
      if (before) { before.go(HOME); await fence(before.c); }
      for (const t of things) {
        const what = `${t.id} ${t.key} (${cell})`;
        if (t.hostile) {
          const is = s.deaths.includes(t.key) ? 'lies' : s.disabled.includes(t.key) ? 'gone' : 'stands';
          tally[is]++;
          if (is === 'gone') { bad(`${what} is neither there nor lies there`); continue; }
          await beside(u, t);
          if (is === 'stands') {
            const epoch = await epochAt(cell); await obey();
            world.peer.sendEvent('ActorDeath', { ref: wire(t), cellKey: cell, epoch, deathNo: ++deaths, killedRecordId: t.id, killerPlayerId: u.id, hitters: [u.id], x: t.at[0], y: t.at[1], z: t.at[2], rotZ: 0 });
            await fence(world.peer); await obey();
          }
          const { no } = await empty(u, t);
          if (no.length) bad(`${what}, who ${is}: ${no.slice(0, 3).join(', ')}`);
        } else if (t.slave) {
          if (s.disabled.includes(t.key) || s.deaths.includes(t.key)) { bad(`the slave ${what} is not there`); continue; }
          await beside(u, t);
          u.c.sendEvent('ObjectEnabled', { ref: wire(t), cellKey: cell, enabled: false, script: 'slaveScript' } as never); // freed, and off at the next door
        } else if (t.type === 'CONT' || t.type === 'DOOR') {
          await beside(u, t);
          if (s.traps[t.key]) bad(`the trap of ${what} is gone already`);
          if (s.doors[t.key]) bad(`${what} stands open`);
          if (t.lock > 0) {
            const l = s.locks[t.key] as J | undefined;
            if (l && Number(l['lockLevel'] ?? 0) !== t.lock) bad(`the lock of ${what} is ${JSON.stringify(l)}, not ${t.lock}`);
            u.c.sendEvent('ObjectLock', { ref: wire(t), cellKey: cell, hand: true });
          }
          if (t.trap) u.c.sendEvent('ObjectTrap', { ref: wire(t), cellKey: cell });
          await fence(u.c);
          if (t.type === 'DOOR') { u.c.sendEvent('DoorState', { ref: wire(t), cellKey: cell, open: true }); await fence(u.c); u.c.sendEvent('DoorState', { ref: wire(t), cellKey: cell, open: false }); await fence(u.c); }
          else if (t.items.length) { const { no } = await empty(u, t); if (no.length) bad(`${what}: ${no.slice(0, 3).join(', ')}`); }
        } else if (LOOSE.has(t.type)) {
          if (s.deleted.includes(t.key)) { bad(`${what} does not lie there any more`); continue; }
          await beside(u, t);
          const id = ++op; u.c.sendEvent('ObjectTakeRequest', { ref: wire(t), itemId: t.id, n: 1, cellKey: cell, opId: id });
          const r = (): J | undefined => evs(u.c, 'ObjectTakeResult').find((e) => e['opId'] === id);
          await until(() => r() !== undefined, 5000);
          if (r()?.['ok'] !== true) bad(`${what}: ${String(r()?.['reason'] ?? 'no answer')}`); else u.body.give(t.id, 1);
        }
      }
      stood[k - 1]! += tally.stands;
      if (tally.stands + tally.lies + tally.gone) rows.push(`${k}\t${cell}\tstands ${tally.stands}, lies ${tally.lies}, gone ${tally.gone}`);
      u.c.inbox.events = u.c.inbox.events.filter((e) => !/^(Container|ObjectTake|WorldCellState|CellSnapshot)/.test(e.name));
    }
    if (before) { await before.settle(); await before.gone(); }
    before = u;
    world.server.api.world.advanceTime(HOURS); // the wall clock stays: a jump of it reads as a dead line
  }
  const count = (f: (t: Thing) => boolean): number => [...cells.values()].flat().filter(f).length;
  console.log(`# people: ${PEOPLE}; enemies ${count((t) => t.hostile)}, chests ${count((t) => t.type === 'CONT')}, loose ${count((t) => LOOSE.has(t.type))}, locked ${count((t) => t.lock > 0)}, traps ${count((t) => t.trap)}, slaves ${count((t) => t.slave)}; wrong: ${wrong.length}`);
  console.log(`# enemies who stand for the 1st to the last: ${stood.join(' ')}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.txt`, [...wrong, '', ...rows].join('\n'));
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});
