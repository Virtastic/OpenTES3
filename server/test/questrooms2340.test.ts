// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2340 on: DOZENS IN THE SAME QUEST ROOM IN THE SAME MINUTE. firstevening1848.test.ts sends twenty people one after another; here all of
// them (ROOM_PEOPLE, 24; every fourth with a friend in a party) are in the room together and do everything at once, each in an order of their own: they
// strike down whoever is hostile, search the body, empty every chest and pick up whatever lies about. On the real server with the retail tables; the
// simulator is a stand-in. Judged: everybody has every fixed thing of every chest and body, and every thing that lies about.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] [ROOM_PEOPLE=40] ../ci/capped.sh 4 -- npx tsx --test test/questrooms2340.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import type { Tools } from './hostile';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const PLACES = process.env.OMW_PLACES ? new RegExp(process.env.OMW_PLACES) : /^(arkngthand|andrano ancestral tomb$|ulummusa$|ilunibi, soul's rattle$|balmora, (caius cosades' house|guild of mages|guild of fighters)$)/;
const PEOPLE = Number(process.env.ROOM_PEOPLE ?? 24), HOME = 'Seyda Neen, Census and Excise Office';
const LOOSE = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'BOOK', 'INGR', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA']);
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Item = { id: string; n: number };
type Thing = { id: string; type: string; key: string; cell: string; index: number; at: [number, number, number]; items: Item[]; hostile: boolean; owned: boolean; person: boolean };
const cells = new Map<string, Thing[]>();
let world: HostileWorld;
const wire = (r: Thing) => ({ __refnum: { index: r.index, contentFile: 1 } });
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = performance.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = performance.now(); left -= Math.min(n - t, 100); t = n; } return true; };

before(async () => {
  if (!MW) return;
  const tables = process.env.OMW_TABLES || tmpDir('rooms-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const recs = new Map<string, { type: string; items: Item[] }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (['NPC_', 'CREA', 'CONT'].includes(r.type) || LOOSE.has(r.type)) recs.set(id, { type: r.type, items: r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) })) });
  }
  for (const r of readRecords(files[0]!)) {
    if (r.type !== 'CELL') continue;
    const cell = lc(zstr(r.subs.find(([k]) => k === 'NAME')![1]));
    if (!PLACES.test(cell)) continue;
    const here: Thing[] = []; let cur: Thing | undefined;
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') here.push(cur = { id: '', type: '', key: `c:${b.readUInt32LE(0)}:1`, cell, index: b.readUInt32LE(0), at: [0, 0, 0], items: [], hostile: false, owned: false, person: false });
      else if (!cur) continue;
      else if (k === 'NAME') cur.id = lc(zstr(b));
      else if (k === 'ANAM' || k === 'CNAM') cur.owned = true;
      else if (k === 'DATA' && b.length === 24) cur.at = [b.readFloatLE(0), b.readFloatLE(4), b.readFloatLE(8)];
    }
    cells.set(cell, here.flatMap((t) => {
      const rec = recs.get(t.id), sum = new Map<string, number>();
      if (!rec) return [];
      for (const i of rec.items) if (!levelled.has(i.id)) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n);
      const person = rec.type === 'NPC_' || rec.type === 'CREA';
      return [{ ...t, type: rec.type, person, items: [...sum].map(([id, n]) => ({ id, n })), hostile: person && !t.id.startsWith('dead ') && (fights.get(t.id) ?? 30) >= 80 }];
    }));
  }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true },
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
/** The simulator answers what is in a chest or on a body, all the while. */
function answers(epochs: Map<string, number>): () => void {
  const inbox = world.peer.inbox.events, was = inbox.push;
  inbox.push = (...es): number => {
    for (const e of es) {
      const v = e.value as J, cell = v?.['cellKey'] as string;
      if (e.name === 'ActorRevive') world.peer.sendEvent('ActorRevive', { ref: v['ref'] as never, cellKey: cell, epoch: epochs.get(cell)! });
      if (e.name !== 'ContainerSeedAsk') continue;
      const h = cells.get(cell)?.find((x) => x.index === (v['ref'] as { __refnum: { index: number } }).__refnum.index);
      if (h) world.peer.sendEvent('ContainerOpen', { ref: v['ref'] as never, cellKey: cell, contents: h.items, ...(v['corpse'] !== undefined ? { corpse: v['corpse'] as number } : {}), ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}) });
    }
    return was.apply(inbox, es);
  };
  return () => { inbox.push = was; };
}

test(`finding 2340: ${PEOPLE} people in one quest room at the same time: each has what the only visitor would have`, { skip, timeout: 1_500_000 }, async () => {
  const wrong: string[] = [], slow: number[] = [];
  const people: Soul[] = [];
  for (let k = 0; k < PEOPLE; k++) { const u = new Soul(world, `Guest ${String.fromCharCode(65 + Math.floor(k / 26))}${String.fromCharCode(65 + (k % 26))}`); await u.create(HOME); people.push(u); }
  for (let k = 0; k + 1 < PEOPLE; k += 8) { world.server.social.partyInvite(people[k]!.me, people[k + 1]!.me.accountKey); world.server.social.partyAccept(people[k + 1]!.me, people[k]!.me.accountKey); }
  // All on the errand for the puzzle box: its script hands a click on only from there (finding 2412), earlier clicks get no answer.
  for (const u of people) u.c.sendEvent('JournalEntry', { questId: 'A1_2_AntabolisInformant', index: 1 });
  assert.ok(await until(() => people.every((u) => Object.entries(world.server.playerStore.getCached(u.me.charId)?.journal ?? {}).some(([q, i]) => q.toLowerCase() === 'a1_2_antabolisinformant' && Number(i) >= 1))), 'everybody has been sent for the box');
  const epochs = new Map<string, number>(), stop = answers(epochs), counts = new Map<string, number>();
  for (const [cell, things] of cells) {
    people[0]!.go(cell); await fence(people[0]!.c);
    epochs.set(cell, await epochAt(cell));
    const lying = things.filter((t) => LOOSE.has(t.type) && !t.owned), chests = things.filter((t) => t.type === 'CONT' && t.items.length > 0 && !t.owned), foes = things.filter((t) => t.hostile);
    counts.set(cell, lying.length + chests.length + foes.length);
    await Promise.all(people.map(async (u) => { u.cell = cell; u.c.sendCellChange(cell, ...((foes[0] ?? chests[0] ?? lying[0] ?? things[0])!.at)); await fence(u.c); u.awake(); }));
    // Everybody strikes: one death each, all of them its killers.
    for (const f of foes) world.peer.sendEvent('ActorDeath', { ref: wire(f), cellKey: cell, epoch: epochs.get(cell)!, deathNo: ++deaths, killedRecordId: f.id, killerPlayerId: people[deaths % PEOPLE]!.id, hitters: people.map((u) => u.id), x: f.at[0], y: f.at[1], z: f.at[2], rotZ: 0 });
    await fence(world.peer);
    await Promise.all(people.map(async (u, k) => {
      const todo = [...lying, ...chests, ...foes].map((t, i) => ({ t, at: (i * 7919 + k * 104729) % 1009 })).sort((a, b) => a.at - b.at).map((x) => x.t);
      for (const t of todo) {
        const what = `${k}: ${t.id} ${t.key} (${cell})`, from = performance.now();
        u.c.sendCellChange(cell, t.at[0], t.at[1], t.at[2]);
        await fence(u.c); u.awake();
        if (LOOSE.has(t.type)) {
          const id = ++op; u.c.sendEvent('ObjectTakeRequest', { ref: wire(t), itemId: t.id, n: 1, cellKey: cell, opId: id });
          const r = (): J | undefined => evs(u.c, 'ObjectTakeResult').find((e) => e['opId'] === id);
          await until(() => r() !== undefined, 10_000);
          if (r()?.['ok'] !== true) wrong.push(`${what}: ${String(r()?.['reason'] ?? 'no answer')}`);
        } else if (t.items.length) {
          u.c.sendEvent('ContainerOpen', { ref: wire(t), cellKey: cell, contents: t.items });
          await fence(u.c);
          const asked = t.items.map((i) => { u.c.sendEvent('ContainerOpRequest', { ref: wire(t), cellKey: cell, opId: ++op, op: 'take', itemId: i.id, n: i.n }); return { ...i, op }; });
          const of = (id: number): J | undefined => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === id);
          await until(() => asked.every((a) => of(a.op)), 10_000);
          const no = asked.filter((a) => of(a.op)?.['ok'] !== true).map((a) => `${a.id}: ${String(of(a.op)?.['reason'] ?? 'no answer')}`);
          if (no.length) wrong.push(`${what}: ${no.slice(0, 3).join(', ')}`);
        }
        slow.push(performance.now() - from);
      }
      u.c.inbox.events = u.c.inbox.events.filter((e) => !/^(Container|ObjectTake|WorldCellState|CellSnapshot)/.test(e.name));
    }));
  }
  stop();
  slow.sort((a, b) => a - b);
  console.log(`# people ${PEOPLE}; things ${[...counts].map(([c, n]) => `${c} ${n}`).join(', ')}; one thing taken in ${Math.round(slow[Math.floor(slow.length / 2)]!)} ms (half), ${Math.round(slow.at(-1)!)} ms (the longest)`);
  const by = new Map<string, number>(); for (const x of wrong) { const k = x.replace(/^\d+: /, ''); by.set(k, (by.get(k) ?? 0) + 1); }
  assert.equal(wrong.length, 0, `${wrong.length}:\n${[...by].slice(0, 40).map(([k, n]) => `${n}x ${k}`).join('\n')}`);
});
