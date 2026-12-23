// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: WHAT IS LEFT WHERE A QUEST LOOKS FOR IT, and what a quest sends somebody to fetch, with other people
// about, on the real server with the retail tables. (1) Every chest a script or a line looks into, or puts something into; (2) every
// placed thing that a quest asks for, that opens a door, or that there is one of. A friend and a stranger go first, with the wrong
// thing or for the right one; the page is closed; the server goes down without a farewell; forty days go by.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] ../ci/capped.sh 4 -- npx tsx --test test/questchests.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
const HOME = "Balmora, Caius Cosades' House";

/** chest -> what somebody lays into it by hand (`put`), or a script or a line puts there for them (`script`). */
const PUT: Record<string, string[]> = {
  de_p_chest_02_sirilonwe: ['bookskill_heavy armor3'], de_p_desk_01_galbedir: ['misc_fakesoulgem'], chest_small_02_hhrd: ['bk_landdeedfake_hhrd'],
  com_chest_02_jeanne_u: ['misc_dwarfbone_unique'], de_p_chest_02salynsaret: ['glass_dagger_enamor', 'bk_enamor'], chest_clawfang_unique: ['misc_bm_clawfang_unique'],
};
const SCRIPT: Record<string, [string, number, string]> = {
  com_chest_02_maryn: ['ingred_raw_ebony_01', 5, 'colonychestmaryn'], chest_small_02_anararen: ['devil_tanto_tgamg', 1, '@dialogue:aengoth the jeweler'],
  de_r_drawers_01_hlaalo: ['p_vintagecomberrybrandy1', 1, '@dialogue:hecerinde'], 'crate_01_anis seloth': ['bk_dispelrecipe_tgca', 1, '@dialogue:aengoth the jeweler'],
  com_chest_02_puzzlecana: ['silver longsword', 1, '@dialogue:puzzlecanal'], com_chest_02_jzhirr: ['bk_letterfromllaalam2', 1, '@dialogue:llaalam'], crate_01_telvos1: ['hortatorrobe', 1, 'aryonscript'],
};
type Chest = { id: string; r: Ref; items: Item[]; flags: number };
const chests: Chest[] = [], things: { id: string; r: Ref }[] = [];
let world: HostileWorld, pos: Record<string, Record<string, [number, number, number]>>;
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const until = async (f: () => boolean, ms = 10_000): Promise<boolean> => { const end = performance.now() + ms; while (!f()) { if (performance.now() > end) return false; await nap(5); } return true; };
const realNow = Date.now;
let ahead = 0, op = 0;

before(async () => {
  if (!MW) return;
  Date.now = () => realNow() + ahead;
  const tables = process.env.OMW_TABLES || tmpDir('questchest-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const json = <T>(f: string): T => JSON.parse(readFileSync(join(tables, f), 'utf8')) as T;
  const ct = json<{ questItems: string[]; keyItems: string[]; loneItems: string[]; rewardArtifacts: string[] }>('content-table.json');
  const once = new Set([...ct.questItems, ...ct.keyItems, ...ct.loneItems, ...ct.rewardArtifacts].map(lc));
  pos = json('ref-positions.json');
  const { refsById } = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]> } }>('scan-quests')).load(files);
  const at = (p: { refKey: string; cell: string }): Ref => { const [, i, f] = p.refKey.split(':'); return { index: Number(i), file: Number(f) + 1, key: `c:${i}:${Number(f) + 1}`, cell: p.cell }; };
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type !== 'CONT' || !(id in PUT || id in SCRIPT)) continue;
    const place = refsById.get(id)?.[0];
    if (!place || chests.some((c) => c.id === id)) continue;
    const items = r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) }));
    chests.push({ id, r: at(place), items, flags: sub(r, 'FLAG')?.readUInt32LE(0) ?? 0 });
  }
  const carried = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) if (['MISC', 'BOOK', 'WEAP', 'ARMO', 'CLOT', 'INGR', 'ALCH', 'APPA', 'LIGH', 'LOCK', 'PROB', 'REPA'].includes(r.type)) carried.add(lc(zstr(sub(r, 'NAME'))));
  for (const id of once) if (carried.has(id)) for (const p of (refsById.get(id) ?? []).slice(0, 2)) if (p.cell !== 'toddtest') things.push({ id, r: at(p) });
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true, questCorpseLootSeconds: 1 },
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000 } });
  await world.start();
});
after(async () => { Date.now = realNow; await world?.stop(); });

const evs = (c: Soul['c'], name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
async function hold(cell: string, at: readonly number[]): Promise<void> {
  const c = world.peer;
  if (world.server.world.holderOf(cell) === c.playerId) return;
  c.sendCellChange(cell, at[0]!, at[1]!, at[2]!);
  await until(() => world.server.world.holderOf(cell) === c.playerId, 1500); // not the rooms of the first minutes: everybody has those alone
}
async function enter(u: Soul, r: Ref): Promise<J> {
  const at = pos[r.cell]?.[`c:${r.index}:${r.file - 1}`] ?? Object.values(pos[r.cell] ?? {})[0] ?? [0, 0, 0];
  if (u.cell === r.cell) { u.go(HOME); await fence(u.c); }
  const n = evs(u.c, 'WorldCellState').length;
  u.cell = r.cell;
  u.c.sendCellChange(r.cell, at[0]!, at[1]!, at[2]!);
  assert.ok(await until(() => evs(u.c, 'WorldCellState').slice(n).some((e) => lc(e['cellKey']) === lc(r.cell))), `${u.name} is in ${r.cell}`);
  u.awake();
  await hold(r.cell, at);
  return evs(u.c, 'WorldCellState').slice(n).filter((e) => lc(e['cellKey']) === lc(r.cell)).at(-1)!;
}
const answerSeeds = async (h: Chest): Promise<void> => {
  for (const e of evs(world.peer, 'ContainerSeedAsk')) if (lc(e['cellKey']) === lc(h.r.cell)) world.peer.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items, ...(e['vphase'] !== undefined ? { vphase: e['vphase'] as string } : {}) });
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  await fence(world.peer);
};
/** What this one finds in the chest when they open it. */
async function look(u: Soul, h: Chest): Promise<Map<string, number> | undefined> {
  u.c.sendEvent('ObjectLock', { ref: wire(h.r), cellKey: h.r.cell, hand: true }); // each with their own lockpick
  const n = evs(u.c, 'ContainerState').length;
  u.c.sendEvent('ContainerOpen', { ref: wire(h.r), cellKey: h.r.cell, contents: h.items });
  await fence(u.c); await nap(20); await answerSeeds(h); await fence(u.c);
  if (!await until(() => evs(u.c, 'ContainerState').length > n, 5000)) return undefined;
  const m = new Map<string, number>(), s = evs(u.c, 'ContainerState').at(-1)!;
  for (const i of Object.values((s['items'] ?? []) as Item[])) m.set(lc(i.id), (m.get(lc(i.id)) ?? 0) + i.n);
  return m;
}
async function move(u: Soul, h: Chest, what: 'put' | 'take', id: string, n = 1): Promise<string> {
  const opId = ++op;
  u.c.sendEvent('ContainerOpRequest', { ref: wire(h.r), cellKey: h.r.cell, opId, op: what, itemId: id, n });
  const got = (): J | undefined => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === opId);
  if (!await until(() => got() !== undefined, 5000)) return 'silent';
  if (got()!['ok'] !== true) return String(got()!['reason']);
  u.body.item(id, what === 'put' ? -n : n); u.tick(); await fence(u.c);
  return 'ok';
}
const back = async (u: Soul): Promise<void> => { u.cell = HOME; await u.back(false); await u.settle(); };
async function days(n: number, all: Soul[], crash: boolean): Promise<void> {
  for (const u of all) { await u.settle(); await u.gone(); }
  await nap(700);
  ahead += n * 24 * 3600_000 / 30;
  await world.restart(crash);
  world.server.api.world.advanceTime(n * 24);
  for (const u of all) await back(u);
}
async function three(names: string[]): Promise<[Soul, Soul, Soul]> {
  const [a, b, s] = names.map((n) => new Soul(world, n)) as [Soul, Soul, Soul];
  for (const u of [a, b, s]) { await u.create(HOME); u.awake(); }
  assert.equal(world.server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(world.server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  return [a, b, s];
}

test('what somebody lays into the chest a quest looks into stays theirs, whoever else comes and however long they are away', { skip, timeout: 900_000 }, async () => {
  const [a, b, s] = await three(['Avis', 'Brannoc', 'Sella']), wrong: string[] = [], credit: string[] = [], native = new Map<string, Map<string, number>>();
  const bad = (h: Chest, what: string): void => { wrong.push(`${h.id}: ${what}`); };
  assert.equal(chests.length, Object.keys(PUT).length + Object.keys(SCRIPT).length, chests.map((c) => c.id).join());
  for (const u of [a, b, s]) { for (const id of Object.values(PUT).flat()) u.body.give(id, 1); u.body.give('ingred_bread_01', 60); u.tick(); await u.settle(); }
  const want = (h: Chest): [string, number][] => h.id in PUT ? PUT[h.id]!.map((i) => [i, 1]) : [[SCRIPT[h.id]![0], SCRIPT[h.id]![1]]];
  for (const h of chests) {
    for (const u of [b, s]) { // first a friend and a stranger, with the wrong thing
      await enter(u, h.r);
      const m = await look(u, h);
      if (!m) { bad(h, `${u.name} cannot open it`); continue; }
      const r = await move(u, h, 'put', 'ingred_bread_01', 2);
      if (r !== 'ok') bad(h, `${u.name} cannot lay bread in: ${r}`);
    }
    await enter(a, h.r);
    const m = await look(a, h);
    if (!m) { bad(h, 'Avis cannot open it'); continue; }
    if (m.has('ingred_bread_01')) bad(h, "somebody else's bread is in Avis' chest");
    for (const i of h.items) if ((m.get(i.id) ?? 0) < 1 && !/^(random|l_)/.test(i.id)) bad(h, `${i.id} is not there for Avis`);
    native.set(h.id, m);
    if (h.id in PUT) for (const i of PUT[h.id]!) { const r = await move(a, h, 'put', i); if (r !== 'ok') bad(h, `Avis cannot lay ${i} in: ${r}`); }
    else {
      const [item, count, script] = SCRIPT[h.id]!;
      a.c.sendEvent('ScriptEffect', { kind: 'additem', ref: wire(h.r), cellKey: h.r.cell, args: { item, count }, script });
      await fence(a.c); await nap(50);
    }
    for (const u of [b, s]) for (const [i] of want(h)) { // and then they are after what is hers
      const had = (native.get(h.id)!.get(i) ?? 0), sees = (await look(u, h))?.get(i) ?? 0;
      const r = await move(u, h, 'take', i, had + 1);
      if (u === b && h.id in SCRIPT) { credit.push(`${h.id}: ${sees}, ${r}`); continue; }
      if (sees > had) bad(h, `${u.name} sees ${sees} ${i}`);
      if (r === 'ok') bad(h, `${u.name} takes ${had + 1} ${i}`);
    }
  }
  const check = async (u: Soul, when: string): Promise<void> => {
    for (const h of chests) {
      await enter(u, h.r);
      const m = await look(u, h);
      for (const [i, n] of want(h)) if ((m?.get(i) ?? 0) !== n + (native.get(h.id)?.get(i) ?? 0)) bad(h, `${when}: ${m?.get(i) ?? 0} ${i} for ${u.name}`);
    }
  };
  console.log(`# a friend who stood by when it was put there sees, and is told: ${credit.join('; ')}`);
  await check(a, 'at once');
  await days(0, [a, b, s], true); await check(a, 'after a crash');
  await days(4, [a, b, s], false); await check(a, 'after four days');
  for (const u of [b, s]) for (const h of chests) { await enter(u, h.r); const m = await look(u, h); if ((m?.get('ingred_bread_01') ?? 0) !== 2) bad(h, `${u.name}'s own bread: ${m?.get('ingred_bread_01')}`); }
  await days(40, [a, b, s], false); await check(a, 'after forty-four days');
  for (const h of chests) { await enter(a, h.r); await look(a, h); for (const [i, n] of want(h)) { const r = await move(a, h, 'take', i, n); if (r !== 'ok') bad(h, `Avis cannot take ${i} back: ${r}`); } }
  console.log(`# ${chests.length} chests; respawning: ${chests.filter((c) => c.flags & 2).map((c) => c.id).join(', ') || 'none'}`);
  assert.equal(wrong.length, 0, `${wrong.length}:\n${wrong.slice(0, 40).join('\n')}`);
});

test('what a quest sends somebody to fetch lies there for each of them, whoever was there before', { skip, timeout: 1_500_000 }, async () => {
  const [a, b, s] = await three(['Dorn', 'Edra', 'Fenas']), wrong: string[] = [], places = new Map<string, typeof things>();
  for (const t of things) { const l = places.get(t.r.cell) ?? []; l.push(t); places.set(t.r.cell, l); }
  // All on the errand for the puzzle box: its script hands a click on only from there (finding 2412), an earlier click gets no answer.
  for (const u of [a, b, s]) u.c.sendEvent('JournalEntry', { questId: 'A1_2_AntabolisInformant', index: 1 });
  assert.ok(await until(() => [a, b, s].every((u) => Object.entries(world.server.playerStore.getCached(u.me.charId)?.journal ?? {}).some(([q, i]) => lc(q) === 'a1_2_antabolisinformant' && Number(i) >= 1))), 'everybody has been sent for the box');
  let taken = 0;
  const hidden = new Set<string>();
  const round = async (u: Soul, again: boolean): Promise<void> => {
    for (const [, list] of places) for (const t of list) {
      const st = await enter(u, t.r), opId = ++op;
      const off = Array.isArray(st['disabled']) && (st['disabled'] as string[]).includes(t.r.key), del = Array.isArray(st['deleted']) && (st['deleted'] as string[]).includes(t.r.key);
      if (off) { hidden.add(t.id); continue; } // not there until a quest puts it there: for nobody
      if (del !== again) wrong.push(`${t.id} in ${t.r.cell}: ${again ? 'there again for' : 'gone before'} ${u.name}`);
      u.c.sendEvent('ObjectTakeRequest', { opId, ref: wire(t.r), cellKey: t.r.cell, itemId: t.id, n: 1 });
      const got = (): J | undefined => evs(u.c, 'ObjectTakeResult').find((e) => e['opId'] === opId);
      if (!await until(() => got() !== undefined, 1500)) { if (!again) wrong.push(`${t.id} in ${t.r.cell}: no answer for ${u.name}`); continue; }
      const ok = got()!['ok'] === true;
      if (ok) {
        taken++; u.body.give(t.id, 1);
        if (t.id === 'misc_dwrv_ark_cube00') u.c.sendEvent('JournalEntry', { questId: 'A1_2_AntabolisInformant', index: 7 }); // its script does with every real take; without it the box counts as never taken
      }
      if (ok === again) wrong.push(`${t.id} in ${t.r.cell}: ${u.name} ${ok ? 'takes it twice' : `is refused: ${String(got()!['reason'])}`}`);
      if (u.c.inbox.events.length > 4000) u.settle && await u.settle();
    }
    await u.settle();
  };
  await round(b, false); await round(s, false); // a friend and a stranger were there first
  await days(40, [a, b, s], true);
  await round(a, false);
  await round(b, true);
  console.log(`# ${things.length} things in ${places.size} places, ${taken} taken, ${hidden.size} not there before their quest`);
  assert.equal(wrong.length, 0, `${wrong.length}:\n${wrong.slice(0, 60).join('\n')}`);
});
