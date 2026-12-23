// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1844 on: A DUNGEON THAT IS CLEARED TWICE, over fifteen days, on the real server with the retail tables. Every
// enemy indoors who attacks on sight and carries a key, a quest's thing or something there is one of; every chest with such a thing.
//   Day 1: A and B, a party, kill him together; B's link dies before the search. A searches him and the chest. C, the third of
//          the party, comes in after the kill and searches too. D (no party) kills him the next time he stands and leaves without a look.
//   Day 2 (26 hours later, the server restarted in the night): B, C and A come back, one after the other, and clear it again: who finds
//          him standing kills him, and everybody searches what lies there.
//   Day 16: D comes back, then A, B and C once more.
// Counted in each one's pack at the end, with what was handed over: nobody lacks a thing whose carrier they could search, and nobody has
// more of it than bodies and chests they came to. An enemy who stands again and falls again is a second body: how many things came twice
// that way is printed, not judged (finding 1722: whether they count as artifacts is the maintainer's call).
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] ../ci/capped.sh 4 -- npx tsx --test test/dungeontwice1844.test.ts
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
type Item = { id: string; n: number };
/** `once`: those of its things nobody may have twice, or never. */
type Holder = { id: string; r: Ref; items: Item[]; once: Item[]; actor: boolean };
const holders: Holder[] = [];
let world: HostileWorld, pos: Record<string, Record<string, [number, number, number]>>;
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const until = async (f: () => boolean, ms = 10_000): Promise<boolean> => { const end = performance.now() + ms; while (!f()) { if (performance.now() > end) return false; await nap(10); } return true; };

// The wall clock, which the server reads for the age of a body. It goes on ticking.
const realNow = Date.now;
let ahead = 0;

before(async () => {
  if (!MW) return;
  Date.now = () => realNow() + ahead;
  const tables = process.env.OMW_TABLES || tmpDir('dungeon-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const holds = new Map<string, { type: string; items: Item[] }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (['NPC_', 'CREA', 'CONT'].includes(r.type)) holds.set(id, { type: r.type, items: r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) })) });
  }
  const json = <T>(f: string): T => JSON.parse(readFileSync(join(tables, f), 'utf8')) as T;
  const ct = json<{ questItems: string[]; keyItems: string[]; loneItems: string[]; rewardArtifacts: string[] }>('content-table.json');
  const once = new Set([...ct.questItems, ...ct.keyItems, ...ct.loneItems, ...ct.rewardArtifacts].map(lc));
  pos = json('ref-positions.json');
  const { refsById } = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]> } }>('scan-quests')).load(files);
  for (const [id, h] of holds) {
    const places = refsById.get(id) ?? [], actor = h.type !== 'CONT';
    if (places.length !== 1 || (actor && (fights.get(id) ?? 30) < 80)) continue;
    const { refKey, cell } = places[0]!, [, index, file] = refKey.split(':'), sum = new Map<string, number>();
    if (/^-?\d+,-?\d+$/.test(cell) || cell === 'toddtest') continue;
    for (const i of h.items) if (!levelled.has(i.id)) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n);
    const items = [...sum].map(([i, n]) => ({ id: i, n })), mine = items.filter((i) => once.has(i.id));
    if (mine.length) holders.push({ id, r: { index: Number(index), file: Number(file) + 1, key: `c:${index}:${Number(file) + 1}`, cell }, items, once: mine, actor });
  }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true, questCorpseLootSeconds: 1 },
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000 } });
  await world.start();
});
after(async () => { Date.now = realNow; await world?.stop(); });

const evs = (c: Soul['c'], name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
/** person -> carrier -> how many bodies (or the one chest) of his they came to; none for a locked chest and for whom no quest has brought in. */
const bodies = new Map<string, Map<string, number>>(), unanswered: string[] = [];
const came = (u: Soul, h: Holder, first = false): void => { const m = bodies.get(u.name) ?? new Map<string, number>(); bodies.set(u.name, m); if (!first || !m.has(h.id)) m.set(h.id, (m.get(h.id) ?? 0) + 1); };
let op = 0, deaths = 0;
const epochAt = async (cell: string): Promise<number> => {
  const c = world.peer;
  if (world.server.world.holderOf(cell) !== c.playerId) { c.sendCellChange(cell, 0, 0, 0); assert.ok(await until(() => world.server.world.holderOf(cell) === c.playerId), `the peer holds ${cell}`); await fence(c); }
  return ([...c.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
};
/** Into the room; how the one of `h` is for them: standing, lying there, or gone from their world. */
async function enter(u: Soul, h: Holder): Promise<'stands' | 'lies' | 'gone'> {
  const at = pos[h.r.cell]?.[`c:${h.r.index}:${h.r.file - 1}`] ?? Object.values(pos[h.r.cell] ?? {})[0] ?? [0, 0, 0], n = evs(u.c, 'WorldCellState').length;
  if (u.cell === h.r.cell) { u.go('Balmora, Caius Cosades\' House'); await fence(u.c); }
  u.cell = h.r.cell;
  u.c.sendCellChange(h.r.cell, at[0], at[1], at[2]);
  assert.ok(await until(() => evs(u.c, 'WorldCellState').slice(n).some((e) => e['cellKey'] === h.r.cell)), `${u.name} is in ${h.r.cell}`);
  u.awake();
  const s = evs(u.c, 'WorldCellState').filter((e) => e['cellKey'] === h.r.cell).at(-1)!, list = (k: string): string[] => Array.isArray(s[k]) ? s[k] as string[] : [];
  return list('deaths').includes(h.r.key) ? 'lies' : list('disabled').includes(h.r.key) ? 'gone' : 'stands';
}
const leave = async (u: Soul): Promise<void> => { u.go('Balmora, Caius Cosades\' House'); await fence(u.c); };
const stand = async (): Promise<void> => { // the simulator does as it is told: he stands up
  for (const e of evs(world.peer, 'ActorRevive')) world.peer.sendEvent('ActorRevive', { ref: e['ref'] as never, cellKey: e['cellKey'] as string, epoch: await epochAt(e['cellKey'] as string) });
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ActorRevive');
  await fence(world.peer);
};
const answerSeeds = async (h: Holder): Promise<void> => {
  for (const e of evs(world.peer, 'ContainerSeedAsk')) if (e['cellKey'] === h.r.cell) world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items, ...(e['corpse'] !== undefined ? { corpse: e['corpse'] as number } : {}) });
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  await fence(world.peer);
};
async function kill(by: Soul[], h: Holder): Promise<void> {
  const epoch = await epochAt(h.r.cell);
  await stand(); // asked as the simulator came in: it says he stands before it says he fell, never the other way round
  world.peer.sendEvent('ActorDeath', { ref: wire(h.r), cellKey: h.r.cell, epoch, deathNo: ++deaths, killedRecordId: h.id, killerPlayerId: by[0]!.id, hitters: by.map((u) => u.id) });
  world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items });
  await fence(world.peer); await nap(20);
  await answerSeeds(h);
}
/** Takes every one of its once-only things that is there. */
async function search(u: Soul, h: Holder): Promise<void> {
  u.c.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items });
  await fence(u.c); await nap(20); await answerSeeds(h); await fence(u.c);
  for (const i of h.once) for (let k = 0; k < 2; k++) { // and grabs twice
    const id = ++op;
    u.c.sendEvent('ContainerOpRequest', { ref: wire(h.r), cellKey: h.r.cell, opId: id, op: 'take', itemId: i.id, n: i.n });
    const got = (): J | undefined => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === id);
    if (!await until(() => got() !== undefined, 5000)) { unanswered.push(`${day} ${u.name} ${h.id} ${i.id}`); continue; }
    if (got()!['ok'] === true) { u.body.give(i.id, i.n); (why[`${u.name} ${h.id} ${i.id}`] ??= []).push(`${day}:TAKEN`); if (!h.actor) came(u, h, true); }
    else (why[`${u.name} ${h.id} ${i.id}`] ??= []).push(`${day}:${String(got()!['reason'])}`);
  }
}
let day = 1;
const why: Record<string, string[]> = {}, saw: Record<string, string[]> = {};
/** One person's turn: in, the fight if he stands, the search, out. */
async function turn(u: Soul, h: Holder, look = true): Promise<void> {
  const is = await enter(u, h);
  (saw[`${u.name} ${h.id}`] ??= []).push(`${day}:${h.actor ? is : 'chest'}`);
  if (h.actor && is === 'stands') { await kill([u], h); came(u, h); }
  if (h.actor && is === 'lies') came(u, h, true); // somebody else's kill, or their own from before
  if (look && is !== 'gone') await search(u, h);
}
/** The night: everybody is out, the server restarts, and `hours` have gone by, on both clocks. */
async function sleep(hours: number, all: Soul[]): Promise<void> {
  for (const u of all) { await u.settle(); if (!u.c.isClosed) await u.gone(); }
  await world.server.flush();
  ahead += hours * 3600_000;
  await world.restart();
  world.server.api.world.advanceTime(hours * 30);
}
const back = async (u: Soul): Promise<void> => { u.cell = 'Balmora, Caius Cosades\' House'; await u.back(false); await u.settle(); };

test('finding 1844: a dungeon cleared twice in fifteen days: everybody has each key, quest\'s thing and one-of-a-kind thing once', { skip, timeout: 1_500_000 }, async () => {
  const [a, b, c, d] = ['Avis', 'Brannoc', 'Cyra', 'Dorn'].map((n) => new Soul(world, n)) as [Soul, Soul, Soul, Soul], all = [a, b, c, d];
  for (const u of all) { await u.create('Balmora, Caius Cosades\' House'); u.awake(); }
  const { social } = world.server;
  for (const f of [b, c]) { assert.equal(social.partyInvite(a.me, f.me.accountKey), 'ok'); assert.equal(social.partyAccept(f.me, a.me.accountKey), 'ok'); }
  const only = process.env.OMW_ONLY ? process.env.OMW_ONLY.split(',') : undefined, rooms = holders.filter((h) => !only || only.includes(h.id));
  const actors = rooms.filter((h) => h.actor), chests = rooms.filter((h) => !h.actor);
  assert.ok(only ? rooms.length > 0 : (actors.length > 50 && chests.length > 30), `${actors.length} enemies, ${chests.length} chests`);
  for (const h of rooms) {
    if (!h.actor) { await turn(a, h); await turn(c, h); await leave(a); await leave(c); continue; }
    const is = await enter(a, h); await enter(b, h);
    (saw[`Avis ${h.id}`] ??= []).push(`1:${is}`); (saw[`Brannoc ${h.id}`] ??= []).push('1:fights');
    if (is === 'stands') { await kill([a, b], h); came(a, h); came(b, h); }
    await b.gone(); // the link dies between the kill and the search
    if (is !== 'gone') await search(a, h);
    await turn(c, h); // a friend who comes in late
    await leave(a); await leave(c);
    await back(b);
  }
  for (const u of [a, b, c]) { await u.settle(); await leave(u); }
  world.server.api.world.advanceTime(73); // he stands again for whoever may fight him
  for (const h of actors) { await enter(d, h); await stand(); await turn(d, h, false); await leave(d); }
  await nap(1300); // what a quest needs is handed over

  await sleep(26, all); day = 2;
  for (const u of [b, c, a]) {
    await back(u);
    for (const h of rooms) { await enter(u, h); await stand(); await turn(u, h); }
    await nap(1300); await u.settle(); await leave(u);
    world.server.api.world.advanceTime(73);
  }
  await sleep(14 * 24, [a, b, c]); day = 16;
  for (const u of [d, a, b, c]) {
    await back(u);
    for (const h of rooms) { await enter(u, h); await stand(); await turn(u, h); }
    await nap(1300); await u.settle(); await leave(u);
    world.server.api.world.advanceTime(73);
  }

  const wrong: string[] = [], carriers = new Map<string, { h: Holder; n: number }[]>();
  let few = 0, many = 0, again = 0;
  for (const h of rooms) for (const i of h.once) carriers.set(i.id, [...(carriers.get(i.id) ?? []), { h, n: i.n }]);
  for (const u of all) for (const [id, by] of carriers) {
    const pack = [...u.body.items].filter(([k]) => lc(k) === id).reduce((n, [, m]) => n + m, 0), seen = (h: Holder): number => bodies.get(u.name)?.get(h.id) ?? 0;
    const least = by.reduce((n, c) => n + (seen(c.h) > 0 ? c.n : 0), 0), most = by.reduce((n, c) => n + seen(c.h) * c.n, 0);
    if (pack > least && pack <= most) again++;
    if (pack >= least && pack <= most) continue;
    if (pack < least) few++; else many++;
    wrong.push(`${u.name} ${pack < least ? 'LACKS' : 'DOUBLE'} ${id}: ${pack}, not ${least}${most > least ? ` to ${most}` : ''}; ${by.map(({ h }) => `${h.id} (${h.r.cell}): saw ${(saw[`${u.name} ${h.id}`] ?? []).join(' ')}, ${(why[`${u.name} ${h.id} ${id}`] ?? []).join(' ')}`).join('; ')}`);
  }
  console.log(`# enemies: ${actors.length}, chests: ${chests.length}, things: ${carriers.size}; lacking: ${few}, doubled: ${many}, once more from one who stood again: ${again}, unanswered: ${unanswered.length}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.txt`, [...wrong, ...unanswered].join('\n'));
  // What the bodies weigh in the database: a killer has each of them dead for good, so it is one record for each, whatever the months.
  await world.server.flush();
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(world.dataDir, 'world', 'world.db'), { readOnly: true });
  let kept = 0, bytes = 0, empty = 0;
  for (const { doc } of db.prepare('SELECT doc FROM cells').all() as { doc: string }[]) for (const fc of Object.values((JSON.parse(doc) as { forkCorpses?: Record<string, { chars: string[]; items: unknown[]; views?: Record<string, { items: unknown[] }> }> }).forkCorpses ?? {})) {
    kept += fc.chars.length; bytes += JSON.stringify(fc).length; empty += fc.chars.filter((c) => (fc.views?.[c]?.items ?? fc.items).length === 0).length;
  }
  db.close();
  console.log(`# bodies kept after 16 days: ${kept} for ${all.length} people, ${empty} of them empty, ${bytes} bytes`);
  assert.deepEqual(unanswered.slice(0, 5), []);
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});
