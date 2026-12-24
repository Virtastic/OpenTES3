// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1849 on: THE PLACES A QUEST SENDS MANY STRANGERS TO, seen from the 5th and the 20th of them. As firstevening1848.test.ts, on the real
// server with the retail tables and a stand-in simulator: twenty people, three minutes (an hour and a half of the world's clock) apart, the next in the room
// before the last one leaves it. Every fourth of them is on none of the quests, the others stand at the step that sends them there. Places: Ilunibi and
// Kogoruhn (main quest), Sargon and Nchuleftingth (guilds), Shishi and Bthungthumz (Great Houses), Old Mournhold, three barrows on Solstheim.
// Judged for each who is on the quest: the one to kill stands (at once, or how long it takes), the kill counts, his body has his things and the quest's own,
// the thing to fetch lies there, locks and traps are whole, chests are full. For the others: whatever lies about and in chests, and that nobody is missing.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] [OMW_PLACES=<cells, a pattern>] ../ci/capped.sh 4 -- npx tsx --test test/questevening1849.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import { fetched, fresh, play, type Body, type HPlan, type Tools } from './hostile';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const PLACES = process.env.OMW_PLACES ? new RegExp(process.env.OMW_PLACES) : /^(ilunibi, |kogoruhn, (bleeding heart|dome of pollock's eve|vault of aerode|hall of maki)$|urshilaku, juno burial$|assu$|sargon$|berandas, underground$|nchuleftingth, |shishi$|bthungthumz$|old mournhold: (tears of amun-shae|teran hall|gedna relvel's tomb|moril manor, north building)|solstheim, (bloodskal|valbrandr|gyldenhul) barrow)/, PEOPLE = 20, HOURS = 1.5, HOME = 'Balmora, Caius Cosades\' House';
const LOOSE = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'BOOK', 'INGR', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA']);
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Item = { id: string; n: number };
type Thing = { id: string; type: string; key: string; cell: string; index: number; file: number; at: [number, number, number]; lock: number; trap: boolean; n: number; items: Item[]; hostile: boolean; slave: boolean };
const cells = new Map<string, Thing[]>();
/** Whom a quest sends them to, and the stage his death writes on the page of whoever killed him. Brerama Selas: no stage, but the
 *  report the quest is after is on him, so he stands up for them as well. */
const TARGETS: Record<string, { quest: string; writes?: number }> = { 'dagoth gares': { quest: 'a2_2_6thhouse', writes: 50 }, 'nerer beneran': { quest: 'fg_beneranbounty' }, 'faves andas': { quest: 'hr_shishireport' }, 'brerama selas': { quest: 'hr_shishireport' },
  'dahrk mezalf': { quest: 'ht_dahrkmezalf' }, wraith_sul_senipul: { quest: 'a2_1_meetsulmatuul' }, 'dreveni hlaren': { quest: 'mg_staffmagnus' }, 'goblin_warchief1': { quest: 'tr_killgoblins' }, 'goblin_warchief2': { quest: 'tr_killgoblins', writes: 50 }, armion: { quest: 'tr_killgoblins', writes: 57 }, yarnar: { quest: 'tr_killgoblins', writes: 58 },
  'dandras vules': { quest: 'tr_dbhunt' }, lich_relvel: { quest: 'ms_crimsonplague', writes: 150 }, draugr_valbrandr: { quest: 'bm_ingmar' }, bm_draugr_bloodskal: { quest: 'bm_bloodskal01' }, bm_sk_champ_bloodskal01: { quest: 'bm_bloodskal01' }, bm_sk_champ_bloodskal02: { quest: 'bm_bloodskal01' } };
/** Who lies there dead from the first day, with a quest's thing on them. */
const BODIES = new Set(['anes vendu', 'warrior dead 01']);
/** How far each quest is when they set out. */
const STEPS: Record<string, number> = { a2_2_6thhouse: 10, fg_beneranbounty: 50, mg_nchuleftingth: 10, hr_shishireport: 10, ht_dahrkmezalf: 10, a2_1_meetsulmatuul: 40, mg_staffmagnus: 10, tr_killgoblins: 40, tr_dbhunt: 1, ms_crimsonplague: 140, bm_ingmar: 21 };
let world: HostileWorld, sent: Body, fights = new Map<string, number>();
const respawns = new Set<string>(), forked = new Set<string>(), carried = new Map<string, string[]>();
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
  fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const recs = new Map<string, { type: string; script: string; items: Item[] }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (r.type === 'NPC_' || r.type === 'CREA') { if ((sub(r, 'FLAG')?.readUInt32LE(0) ?? 0) & (r.type === 'NPC_' ? 4 : 2)) respawns.add(id); else respawns.delete(id); }
    if (['NPC_', 'CREA', 'CONT', 'DOOR'].includes(r.type) || LOOSE.has(r.type)) recs.set(id, { type: r.type, script: lc(zstr(sub(r, 'SCRI'))), items: r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: Math.abs(b.readInt32LE(0)) })) });
  }
  // Each place is one file's own; no later file touches a thing in it.
  for (const [no, f] of files.entries()) for (const r of readRecords(f)) {
    if (r.type !== 'CELL') continue;
    const cell = lc(zstr(r.subs.find(([k]) => k === 'NAME')![1]));
    if (!PLACES.test(cell)) continue;
    const file = no + 1, here: Thing[] = []; let cur: Thing | undefined;
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') assert.equal(b[3], 0, `${cell}: a thing of another file`);
      if (k === 'FRMR') here.push(cur = { id: '', type: '', key: `c:${b.readUInt32LE(0)}:${file}`, cell, index: b.readUInt32LE(0), file, at: [0, 0, 0], lock: 0, trap: false, n: 1, items: [], hostile: false, slave: false });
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
      t.hostile = !t.slave && !BODIES.has(t.id) && ((rec.type === 'NPC_' && !t.id.startsWith('dead ')) || rec.type === 'CREA') && ((fights.get(t.id) ?? 30) >= 70 || t.id in TARGETS);
      for (const i of rec.items) if (!levelled.has(i.id)) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n);
      t.items = [...sum].map(([id, n]) => ({ id, n }));
      cells.set(cell, [...(cells.get(cell) ?? []), t]);
    }
  }
  const content = JSON.parse(readFileSync(join(tables, 'content-table.json'), 'utf8')) as { respawnQuestActors?: string[]; questCarriers?: Record<string, string[]> };
  for (const id of content.respawnQuestActors ?? []) forked.add(lc(id));
  for (const [id, items] of Object.entries(content.questCarriers ?? {})) carried.set(lc(id), items.map(lc));
  const out = process.env.OMW_PLANS || tmpDir('evening-plans-');
  if (!process.env.OMW_PLANS) { const done = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/quest-plans.mjs', import.meta.url)), '--out-dir', out, '--data-dir', MW], { encoding: 'utf8', maxBuffer: 64 << 20 }); assert.equal(done.status, 0, done.stderr.slice(0, 500)); }
  const raw = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')) as HPlan[] | { plans: HPlan[] }, plans = (Array.isArray(raw) ? raw : raw.plans).map(fetched);
  const tools: Tools = { db: loadDialogue(files), answer };
  sent = fresh();
  for (const [id, stage] of Object.entries(STEPS)) {
    const p = plans.find((x) => x.id === id);
    for (const s of p?.steps ?? []) if (s.stage <= stage) { const was = sent.clone(); if (!play(tools, sent, p!, s).ok) sent = was; }
    if ((sent.journal.get(id) ?? -1) < stage) { console.log(`# ${id}: the plan gave ${sent.journal.get(id) ?? '-'}, set to ${stage}`); sent.journal.set(id, stage); }
  }
  // Gares' errand begins where the Urshilaku's rite is over (60), and here one person is on both: as if they were still sent for the bow.
  for (const [id, stage] of Object.entries(STEPS)) if (sent.journal.get(id) !== stage) { console.log(`# ${id}: ${sent.journal.get(id)} set back to ${stage}`); sent.journal.set(id, stage); }
  for (const id of [...carried.values()].flat()) if (sent.items.delete(id)) console.log(`# ${id}: not had yet`);
  world = new HostileWorld(tools, tables, { sharing: { scriptClasses: true, questCorpseLootSeconds: 1 }, ...(process.env.OMW_BUSY ? { respawn: { busyHours: Number(process.env.OMW_BUSY) } } : {}),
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
    else if (h) world.peer.sendEvent('ContainerOpen', { ref: v['ref'] as never, cellKey: cell, contents: h.items, ...(v['corpse'] !== undefined ? { corpse: v['corpse'] as number } : {}), ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}) });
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

/** What the room says now, asked again. */
type Room = Awaited<ReturnType<typeof enter>>;
const look = async (u: Soul, cell: string): Promise<Room> => {
  const n = evs(u.c, 'WorldCellState').length;
  u.c.sendEvent('ResyncRequest', { cellKey: cell });
  await until(() => evs(u.c, 'WorldCellState').length > n, 5000);
  const s = evs(u.c, 'WorldCellState').filter((e) => e['cellKey'] === cell).at(-1)!, list = (k: string): string[] => Array.isArray(s[k]) ? s[k] as string[] : [], map = (k: string): J => (s[k] ?? {}) as J;
  return { deaths: list('deaths'), disabled: list('disabled'), deleted: list('deleted'), locks: map('locks'), doors: map('doors'), traps: map('traps') };
};
const isNow = (s: Room, t: Thing): 'lies' | 'gone' | 'stands' => s.deaths.includes(t.key) ? 'lies' : s.disabled.includes(t.key) ? 'gone' : 'stands';
const factOf = (u: Soul, t: Thing): string | undefined => (world.server.world.viewerFacts?.(u.charId, t.cell) as Record<string, { t: string }> | undefined)?.[t.key]?.t;
/** `u` kills him as the engine has it: an own fight with the peaceful, the shared one with who attacks on sight. */
const kill = async (u: Soul, t: Thing): Promise<string> => {
  const epoch = await epochAt(t.cell), own = (fights.get(t.id) ?? 30) < 80 && (!respawns.has(t.id) || forked.has(t.id));
  await obey();
  const had = evs(u.c, 'WorldKillCount').filter((e) => lc(e['refId']) === t.id).length;
  let vphase: string | undefined, how = 'shared';
  if (own) {
    world.peer.sendEvent('ActorForkRequest', { cellKey: t.cell, epoch, ref: wire(t), recordId: t.id, playerId: u.id, hp: { c: 50, b: 100 } });
    if (await until(() => factOf(u, t) === 'forked', factOf(u, t) === 'enabled' ? 300 : 5000)) { vphase = world.server.phases.keyOf(u.charId, t.cell); how = 'own'; }
    else if (factOf(u, t) !== 'enabled') return `no fight of their own (${factOf(u, t) ?? 'no fact'})`;
  }
  world.peer.sendEvent('ActorDeath', { ref: wire(t), cellKey: t.cell, epoch, deathNo: ++deaths, killedRecordId: t.id, killerPlayerId: u.id, hitters: [u.id], x: t.at[0], y: t.at[1], z: t.at[2], rotZ: 0,
    ...(vphase !== undefined ? { vphase } : {}), ...(respawns.has(t.id) && !own ? { respawns: true } : {}) });
  await fence(world.peer); await obey();
  return await until(() => evs(u.c, 'WorldKillCount').filter((e) => lc(e['refId']) === t.id).length > had, 5000) ? how : `the kill (${how}) did not count`;
};

test('finding 1849: twenty strangers one after another where a quest sends them: the 5th and the 20th find what the 1st found', { skip, timeout: 2_400_000 }, async () => {
  const wrong: string[] = [], seen = new Map<string, string[]>();
  console.log(`# rooms ${cells.size}: ${[...cells.keys()].join(' | ')}`);
  let before: Soul | undefined;
  for (let k = 1; k <= PEOPLE; k++) {
    const u = new Soul(world, `Seeker ${String.fromCharCode(64 + k)}`), on = k % 4 !== 3, stays = k % 2 === 1, bad = (s: string): void => { wrong.push(`${k}${on ? '' : ' (no quest)'}: ${s}`); };
    await u.create(HOME); u.awake();
    if (on) { u.become(sent, HOME); await u.settle(); }
    for (const [cell, all] of cells) {
      const early = before ?? u;
      { early.cell = cell; const d = all.find((t) => t.type === 'DOOR')!; early.c.sendCellChange(cell, d.at[0], d.at[1], d.at[2]); await fence(early.c); early.awake(); }
      await epochAt(cell); await obey();
      if (early === u) { u.go(HOME); await fence(u.c); }
      let s = await enter(u, cell);
      if (before && !stays) { before.go(HOME); await fence(before.c); }
      // The sword first: its script wakes the dead of Bloodskal Barrow for whoever has it.
      const things = [...all].sort((a, b) => Number(b.id.includes('bloodska') && b.type === 'WEAP') - Number(a.id.includes('bloodska') && a.type === 'WEAP'));
      for (const t of things) {
        const what = `${t.id} ${t.key} (${cell})`;
        if (t.hostile) {
          const target = TARGETS[t.id], wanted = target !== undefined && (u.body.journal.get(target.quest) ?? -1) >= 0;
          let is = isNow(s, t), waited = 0;
          if (target) s = await look(u, cell), is = isNow(s, t);
          await beside(u, t);
          // Until he stands, never sooner: he rises on the server's 2 s pass, and a body opened just before it is gone under their hands (`nostate`).
          // The server answers a page that asks again every 2 s, so a round is two seconds. It counts for 2.5 at most: a loaded machine has its looks too.
          for (let left = 12_000, from = performance.now(), last = from; wanted && is !== 'stands' && left > 0;) {
            await nap(250); await obey(); s = await look(u, cell); is = isNow(s, t);
            const now = performance.now(); left -= Math.min(now - last, 2500); last = now; waited = Math.round((now - from) / 1000);
          }
          let how = '';
          if (is === 'stands') { how = await kill(u, t); if (how.length > 6) bad(`${what}: ${how}`); }
          else if (wanted) bad(`${what} is wanted and ${is} for 12 s`);
          if (is !== 'gone') {
            const quest = carried.get(t.id) ?? [], { got, no } = await empty(u, t), rest = no.filter((x) => !quest.some((q) => x.startsWith(`${q}:`)));
            if (rest.length) bad(`${what}, who ${is}: ${rest.slice(0, 3).join(', ')}`);
            for (const q of quest) if (!got.has(q) && !await until(() => evs(u.c, 'AdminGive').some((e) => lc(e['recordId']) === q), 5000)) { if (is === 'stands') bad(`${what}: no ${q}`); }
          }
          if (target) seen.set(what, [...(seen.get(what) ?? []), `${k}${on ? '' : '-'}:${is}${waited ? `+${waited}s` : ''}${how ? `/${how}` : ''}`]);
          if (is === 'stands' && target?.writes && wanted) { u.body.journal.set(target.quest, target.writes); u.tick(); await fence(u.c); }
        } else if (BODIES.has(t.id)) {
          if (s.disabled.includes(t.key) || s.deleted.includes(t.key)) { bad(`the body of ${what} is not there`); continue; }
          await beside(u, t);
          const { got, no } = await empty(u, t);
          for (const q of carried.get(t.id) ?? []) if (!got.has(q)) bad(`${what}: ${no.find((x) => x.startsWith(q)) ?? q}`);
          seen.set(what, [...(seen.get(what) ?? []), `${k}${on ? '' : '-'}:${no.length ? `no ${no.length} of ${t.items.length}` : 'all'}`]);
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
          if (t.id.includes('bloodska')) { u.wrote('bm_bloodskal01', 10); u.body.journal.set('bm_bloodskal01', 10); await fence(u.c); await obey(); s = await look(u, cell); }
        }
      }
      if (before && stays) { before.go(HOME); await fence(before.c); }
      u.c.inbox.events = u.c.inbox.events.filter((e) => !/^(Container|ObjectTake|WorldCellState|CellSnapshot)/.test(e.name));
    }
    if (before) { await before.settle(); await before.gone(); }
    before = u;
    world.server.api.world.advanceTime(HOURS);
    if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.txt`, [`person ${k}`, ...wrong, '', ...[...seen].map(([w, l]) => `${w}\t${l.join(' ')}`)].join('\n'));
  }
  const count = (f: (t: Thing) => boolean): number => [...cells.values()].flat().filter(f).length;
  console.log(`# people ${PEOPLE}; enemies ${count((t) => t.hostile)}, chests ${count((t) => t.type === 'CONT')}, loose ${count((t) => LOOSE.has(t.type))}, locked ${count((t) => t.lock > 0)}, traps ${count((t) => t.trap)}; wrong ${wrong.length}`);
  for (const [w, l] of seen) console.log(`# ${w}: ${l.join(' ')}`);
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 25).join('\n')}`);
});
