// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: FIFTY NEW PLAYERS AT ONCE, from the prison ship to Balmora, on the real server with the retail tables; the simulator is a stand-in.
// Everybody makes a character at the same moment. The first ten to come out of the census office then do their worst in the village: each kills
// everybody who lives there, empties every chest, takes whatever lies about, picks every lock and leaves the doors open, throws things away.
// Judged: whoever comes later, the fiftieth like the first, finds in every place exactly what somebody alone in the world finds: who stands there, who
// talks, what lies there, what is in the chests, every lock; and nobody in creation is touched by any of it. No engine runs here.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] ../ci/capped.sh 4 -- npx tsx --test test/newcomersfifty.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import type { Tools } from './hostile';
import { HostileWorld, Soul, fence, nap } from './hostileworld';
import { renderMetrics } from '../src/metrics';
import { TOWN_LANDING } from '../src/core/arrivals';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const PEOPLE = Number(process.env.OMW_COUNT ?? 50), WORST = 10;
const TOWN = '-2,-9', DOCK = '-1,-9', SHIP = 'imperial prison ship', OFFICE = 'seyda neen, census and excise office', SHOP = 'seyda neen, arrille\'s tradehouse';
const INSIDE = /^(seyda neen, .*|addamasartus|samarys ancestral tomb|balmora, caius cosades' house)$/, OUTSIDE = new Set([TOWN, DOCK, '-2,-10', '-3,-9', '-3,-8', '-3,-10', '-1,-10', '-1,-8', '-2,-8', '0,-9']);
const LOOSE = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'BOOK', 'INGR', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA']);
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Item = { id: string; n: number };
type Thing = { id: string; type: string; key: string; cell: string; index: number; file: number; at: [number, number, number]; lock: number; items: Item[]; restocking: string[]; fight: number; respawns: boolean; gold: number; load: boolean };
const cells = new Map<string, Thing[]>();
let world: HostileWorld;
const wire = (r: Thing) => ({ __refnum: { index: r.index, contentFile: r.file } });
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = performance.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = performance.now(); left -= Math.min(n - t, 100); t = n; } return true; };
const evs = (c: Soul['c'], name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);

before(async () => {
  if (!MW) return;
  const tables = process.env.OMW_TABLES || tmpDir('newcomers-tables-');
  if (!existsSync(join(tables, 'phase-refs.json'))) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  const recs = new Map<string, { type: string; items: Item[]; restocking: string[]; respawns: boolean; gold: number }>(), levelled = new Set<string>();
  for (const f of files) for (const r of readRecords(f)) {
    const id = lc(zstr(sub(r, 'NAME')));
    if (r.type === 'LEVI') levelled.add(id);
    if (!['NPC_', 'CREA', 'CONT', 'DOOR'].includes(r.type) && !LOOSE.has(r.type)) continue;
    const held = r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => ({ id: lc(zstr(b.subarray(4, 36))), n: b.readInt32LE(0) }));
    recs.set(id, { type: r.type, items: held.map((i) => ({ ...i, n: Math.abs(i.n) })), restocking: held.filter((i) => i.n < 0).map((i) => i.id), respawns: r.type === 'NPC_' && ((sub(r, 'FLAG')?.readUInt32LE(0) ?? 0) & 4) !== 0,
      gold: r.type !== 'NPC_' ? 0 : ((d) => !d ? 0 : d.length === 12 ? d.readUInt32LE(8) : d.readUInt32LE(48))(sub(r, 'NPDT')) });
  }
  for (const r of readRecords(files[0]!)) { // (the later files move nothing here that a newcomer meets)
    if (r.type !== 'CELL') continue;
    const d = r.subs.find(([k, b]) => k === 'DATA' && b.length === 12)![1], inside = (d.readUInt32LE(0) & 1) !== 0;
    const cell = inside ? lc(zstr(r.subs.find(([k]) => k === 'NAME')![1])) : `${d.readInt32LE(4)},${d.readInt32LE(8)}`;
    if (!(inside ? INSIDE.test(cell) : OUTSIDE.has(cell))) continue;
    const here: Thing[] = []; let cur: Thing | undefined;
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') here.push(cur = { id: '', type: '', key: `c:${b.readUInt32LE(0)}:1`, cell, index: b.readUInt32LE(0), file: 1, at: [0, 0, 0], lock: 0, items: [], restocking: [], fight: 30, respawns: false, gold: 0, load: false });
      else if (!cur) continue;
      else if (k === 'NAME') cur.id = lc(zstr(b));
      else if (k === 'FLTV') cur.lock = b.readInt32LE(0);
      else if (k === 'DODT') cur.load = true;
      else if (k === 'DATA' && b.length === 24) cur.at = [b.readFloatLE(0), b.readFloatLE(4), b.readFloatLE(8)];
    }
    const kept = here.filter((t) => recs.has(t.id));
    for (const t of kept) {
      const rec = recs.get(t.id)!, sum = new Map<string, number>();
      t.type = rec.type; t.fight = fights.get(t.id) ?? 30; t.respawns = rec.respawns; t.gold = rec.gold; t.restocking = rec.restocking;
      for (const i of rec.items) if (!levelled.has(i.id)) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n);
      t.items = [...sum].map(([id, n]) => ({ id, n }));
    }
    cells.set(cell, kept);
  }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true },
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000 } });
  await world.start();
});
after(async () => { await world?.stop(); });

let op = 0, deaths = 0;
/** The stand-in simulator holds one place at a time and goes where it is needed. */
let turn: Promise<unknown> = Promise.resolve();
const alone = <T>(f: () => Promise<T>): Promise<T> => { const n = turn.then(f); turn = n.catch(() => undefined); return n; };
const epochAt = async (cell: string): Promise<number> => {
  const c = world.peer, m = /^(-?\d+),(-?\d+)$/.exec(cell);
  if (world.server.world.holderOf(cell) !== c.playerId) {
    c.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
    assert.ok(await until(() => world.server.world.holderOf(cell) === c.playerId), `the peer holds ${cell}`); await fence(c);
  }
  return ([...c.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
};
/** The simulator says what is in what it is asked about. */
const obey = async (): Promise<void> => {
  await fence(world.peer);
  for (const e of world.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk')) {
    const v = e.value as J, cell = v['cellKey'] as string, h = cells.get(cell)?.find((x) => x.index === (v['ref'] as { __refnum: { index: number } }).__refnum.index);
    if (h) world.peer.sendEvent('ContainerOpen', { ref: v['ref'] as never, cellKey: cell, contents: h.items, ...(h.gold > 0 ? { gold: h.gold } : {}), ...(v['corpse'] !== undefined ? { corpse: v['corpse'] as number } : {}) });
  }
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  await fence(world.peer);
};
type Seen = { deaths: string[]; disabled: string[]; deleted: string[]; spawned: number; locks: J; doors: J; traps: J; memberVars: J };
const standsIn = new Map<Soul, string>(); // the cell each declared last
const enter = async (u: Soul, cell: string, at?: readonly [number, number, number]): Promise<Seen> => {
  const n = evs(u.c, 'WorldCellState').length, m = /^(-?\d+),(-?\d+)$/.exec(cell), p = at ?? (m ? [Number(m[1]) * 8192 + 4096, Number(m[2]) * 8192 + 4096, 200] : cells.get(cell)?.find((t) => t.type === 'DOOR')?.at ?? [0, 0, 0]);
  u.cell = cell;
  u.c.sendCellChange(cell, p[0]!, p[1]!, p[2]!);
  await fence(u.c); u.awake();
  // Finding 2816: from one place of a cell to another within a second is a flight, and brings nothing anew; said again on the spot, it asks for it all.
  if (standsIn.get(u) === cell) { u.c.sendCellChange(cell, p[0]!, p[1]!, p[2]!); await fence(u.c); }
  standsIn.set(u, cell);
  await until(() => evs(u.c, 'WorldCellState').slice(n).some((e) => e['cellKey'] === cell), 3000); // (the two rooms of the opening have none)
  const s = evs(u.c, 'WorldCellState').filter((e) => e['cellKey'] === cell).at(-1) ?? {}, list = (k: string): string[] => Array.isArray(s[k]) ? s[k] as string[] : [], map = (k: string): J => (s[k] ?? {}) as J;
  return { deaths: list('deaths'), disabled: list('disabled'), deleted: list('deleted'), spawned: Object.keys(map('spawned')).length, locks: map('locks'), doors: map('doors'), traps: map('traps'), memberVars: map('memberVars') };
};
const beside = async (u: Soul, t: Thing): Promise<void> => { standsIn.set(u, t.cell); u.c.sendCellChange(t.cell, t.at[0], t.at[1], t.at[2]); await fence(u.c); u.awake(); };
const spokeAt = new Map<Soul, number>(); // nobody begins more than two talks a second (quests.ts EVENT_RATES), and since finding 2816 the bots walked faster than that
const speak = async (u: Soul, t: Thing): Promise<J | undefined> => {
  await nap(Math.max(0, (spokeAt.get(u) ?? 0) + 550 - performance.now())); spokeAt.set(u, performance.now());
  const had = evs(u.c, 'DialogueLockResult').length;
  u.c.sendEvent('DialogueLock', { ref: wire(t), cellKey: t.cell, want: true });
  await until(() => evs(u.c, 'DialogueLockResult').length > had, 5000);
  const r = evs(u.c, 'DialogueLockResult')[had];
  u.c.sendEvent('DialogueLock', { ref: wire(t), cellKey: t.cell, want: false });
  return r;
};
async function empty(u: Soul, t: Thing): Promise<string[]> {
  u.c.sendEvent('ContainerOpen', { ref: wire(t), cellKey: t.cell, contents: t.items });
  await fence(u.c); await obey();
  const asked = t.items.map((i) => { u.c.sendEvent('ContainerOpRequest', { ref: wire(t), cellKey: t.cell, opId: ++op, op: 'take', itemId: i.id, n: i.n }); return { ...i, op }; });
  const of = (id: number): J | undefined => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === id);
  await until(() => asked.every((a) => of(a.op)), 5000);
  const no: string[] = [];
  for (const a of asked) if (of(a.op)?.['ok'] === true) u.body.give(a.id, a.n); else no.push(`${a.id}: ${String(of(a.op)?.['reason'] ?? 'no answer')}`);
  return no;
}
const take = async (u: Soul, t: Thing): Promise<string | undefined> => {
  const id = ++op; u.c.sendEvent('ObjectTakeRequest', { ref: wire(t), itemId: t.id, n: 1, cellKey: t.cell, opId: id });
  const r = (): J | undefined => evs(u.c, 'ObjectTakeResult').find((e) => e['opId'] === id);
  await until(() => r() !== undefined, 5000);
  if (r()?.['ok'] === true) { u.body.give(t.id, 1); return undefined; }
  return String(r()?.['reason'] ?? 'no answer');
};
const kill = (u: Soul, t: Thing): Promise<string> => alone(async () => {
  const epoch = await epochAt(t.cell), fact = (): string | undefined => (world.server.world.viewerFacts?.(u.charId, t.cell) as Record<string, { t: string }> | undefined)?.[t.key]?.t;
  let vphase: string | undefined;
  if (t.fight < 80 && !t.respawns) {
    world.peer.sendEvent('ActorForkRequest', { cellKey: t.cell, epoch, ref: wire(t), recordId: t.id, playerId: u.id, hp: { c: 50, b: 100 } });
    if (!await until(() => fact() === 'forked', 5000)) return `refused (${fact() ?? 'no fact'})`;
    vphase = world.server.phases.keyOf(u.charId, t.cell);
  }
  world.peer.sendEvent('ActorDeath', { ref: wire(t), cellKey: t.cell, epoch, deathNo: ++deaths, killedRecordId: t.id, killerPlayerId: u.id, hitters: [u.id], x: t.at[0], y: t.at[1], z: t.at[2], rotZ: 0,
    ...(vphase !== undefined ? { vphase } : {}), ...(t.respawns ? { respawns: true } : {}) });
  await fence(world.peer);
  return 'dead';
});
const clean = (u: Soul): void => { u.c.inbox.events = u.c.inbox.events.filter((e) => !/^(Container|ObjectTake|WorldCellState|CellSnapshot|Actor|Player(Move|Equip|Appear|Stats))/.test(e.name)); };
const name = (i: number): string => `Newcomer ${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(97 + i % 26)}`;
/** What of `s` differs from `first`, in words. */
const other = (first: Seen, s: Seen): string[] => {
  const out: string[] = [], what = (k: string): string => { for (const l of cells.values()) { const t = l.find((x) => x.key === k); if (t) return `${t.id} ${k}`; } return k; };
  for (const k of ['deaths', 'disabled', 'deleted'] as const) { for (const x of s[k]) if (!first[k].includes(x)) out.push(`${k}: ${what(x)}`); for (const x of first[k]) if (!s[k].includes(x)) out.push(`no longer ${k}: ${what(x)}`); }
  for (const k of ['locks', 'doors', 'traps', 'memberVars'] as const) for (const x of new Set([...Object.keys(first[k]), ...Object.keys(s[k])])) if (JSON.stringify(first[k][x]) !== JSON.stringify(s[k][x])) out.push(`${k}: ${what(x)} ${JSON.stringify(first[k][x])} -> ${JSON.stringify(s[k][x])}`);
  if (s.spawned !== first.spawned) out.push(`${s.spawned} things more lie about, not ${first.spawned}`);
  return out;
};

test('fifty new players at once: the last finds the village as the first did', { skip, timeout: 1_500_000 }, async () => {
  const wrong: string[] = [], notes: string[] = [];
  assert.ok(cells.size > 20, [...cells.keys()].join(' | '));
  const people = Array.from({ length: PEOPLE }, (_, i) => new Soul(world, name(i)));
  // 1. The ship, the dock, the office, the courtyard and the office again, all at the same moment.
  const inCreation = new Map<string, Seen[]>(), landed = new Map<string, number>();
  const opening = async (u: Soul): Promise<void> => {
    await (u as unknown as { hello: () => Promise<void> }).hello();
    u.c.register(u.name, 'hunter22', { characterId: `c${(0xa11ce000 + people.indexOf(u)).toString(16).padStart(24, '0')}` }); // as the launcher does: the character is written down when creation ends
    await (u as unknown as { welcome: () => Promise<J> }).welcome();
    if (u.me.inChargen !== true) wrong.push(`${u.name} is not in creation`);
    const note = (at: string, s: Seen): void => { inCreation.set(at, [...inCreation.get(at) ?? [], s]); };
    note(SHIP, await enter(u, SHIP, [60, -120, -100]));
    note(DOCK, await enter(u, DOCK, [-8600, -73100, 130]));
    u.c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'warrior', birthsign: 'the warrior', name: u.name });
    note(OFFICE, await enter(u, OFFICE, [100, 100, 200]));
    note(`${TOWN}, the courtyard`, await enter(u, TOWN, [-10900, -71800, 150]));
    await enter(u, OFFICE, [1200, -300, 200]);
  };
  const outside = async (u: Soul, i: number): Promise<Seen> => {
    u.c.sendEvent('ChargenComplete', {});
    const n = evs(u.c, 'AdminTeleport').length, s = await enter(u, TOWN, [TOWN_LANDING.x, TOWN_LANDING.y, TOWN_LANDING.z]);
    const to = evs(u.c, 'AdminTeleport')[n];
    if (i >= WORST) { const k = `${Math.round(Number(to?.['x'] ?? TOWN_LANDING.x))},${Math.round(Number(to?.['y'] ?? TOWN_LANDING.y))}`; landed.set(k, 1 + (landed.get(k) ?? 0)); }
    if (u.me.inChargen === true) wrong.push(`${u.name} is still in creation`);
    for (const [id, k] of [['bk_a1_1_caiuspackage', 1], ['gold_001', 87], ['bk_a1_1_directionscaiuscosades', 1]] as const) u.body.item(id, k);
    u.body.journal.set('a1_1_findspymaster', 1); u.tick(true); await u.settle();
    return s;
  };
  // Half the crowd is through before the worst ten begin, the other half is still in creation while it happens.
  await Promise.all(people.map(opening));
  const fargoth = [...cells.values()].flat().find((t) => t.id === 'fargoth')!, enemy = new Set([...cells.values()].flat().filter((t) => t.fight >= 80).map((t) => `deaths: ${t.id} ${t.key}`));
  const bad = people.slice(0, WORST), rest = people.slice(WORST, -1), last = people.at(-1)!;
  const clear = new Map<string, Seen>(); // what the first one out found, before anybody touched a thing
  clear.set(TOWN, await outside(people[0]!, 0));
  for (const cell of cells.keys()) if (cell !== TOWN && cell !== OFFICE && cell !== SHIP) clear.set(cell, await enter(people[0]!, cell));
  await Promise.all(bad.slice(1).map((u, i) => outside(u, i + 1)));

  // 2. The worst ten, one after another in each place.
  const did = { killed: 0, refused: 0, emptied: 0, took: 0, locks: 0 };
  for (const u of bad) for (const [cell, things] of cells) {
    if (cell === OFFICE || cell === SHIP) continue;
    await enter(u, cell); clean(u);
    for (const t of things) {
      if (t.id.startsWith('chargen')) continue;
      await beside(u, t);
      if (t.type === 'NPC_' || t.type === 'CREA') {
        if (t.fight >= 80 && u !== bad[0]) continue; // the enemies of the cave are everybody's: the first kills them (finding 1848)
        if (t.respawns) continue; // a guard of the town: no newcomer kills one
        if (t.id === 'processus vitellius') { const no = await empty(u, t); if (no.length) wrong.push(`${u.name}, ${t.id}: ${no.slice(0, 2).join(', ')}`); continue; } // he lies there from the start
        const how = await kill(u, t);
        if (how === 'dead') did.killed++; else { did.refused++; notes.push(`${u.name} on ${t.id}: ${how}`); }
      } else if (t.type === 'CONT' || t.type === 'DOOR') {
        if (t.lock > 0) { u.c.sendEvent('ObjectLock', { ref: wire(t), cellKey: cell, hand: true }); did.locks++; }
        if (t.type === 'DOOR') { if (!t.load) u.c.sendEvent('DoorState', { ref: wire(t), cellKey: cell, open: true }); }
        else if (t.items.length) { const no = await empty(u, t); if (no.length) wrong.push(`${u.name}, ${t.id} in ${cell}: ${no.slice(0, 2).join(', ')}`); did.emptied++; }
      } else { const no = await take(u, t); if (no) wrong.push(`${u.name}, ${t.id} in ${cell}: ${no}`); did.took++; }
    }
    u.tick(); clean(u);
  }
  await enter(bad[1]!, fargoth.cell); await beside(bad[1]!, fargoth);
  bad[1]!.c.sendEvent('MemberVarUpdate', { ref: wire(fargoth), cellKey: fargoth.cell, name: 'state', value: -1 }); // his own business with Fargoth
  for (const u of bad) await u.settle();
  assert.equal((await enter(bad[1]!, fargoth.cell)).memberVars[fargoth.key] !== undefined, true, 'what one did with Fargoth is kept for them');

  // 3. Everybody else comes out at once and looks at every place; the fiftieth touches everything as well.
  const demand = (): string => renderMetrics().split('\n').filter((l) => /^opentes3_phase_(active|max|capped_players{|capped_total|forks_total|variants_max)/.test(l)).join(', ');
  notes.push(`peer worlds with the worst ten about: ${demand()}`);
  await Promise.all([...rest, last].map((u, i) => outside(u, WORST + i)));
  notes.push(`peer worlds with all fifty in the village: ${demand()}`);
  const shared = new Set<string>(), differs = new Map<string, number>(), saw = async (u: Soul, cell: string): Promise<void> => {
    for (const d of other(clear.get(cell)!, await enter(u, cell))) {
      if (d.startsWith('doors: ') || enemy.has(d)) { shared.add(`${cell}: ${d}`); continue; } // a door that swings stands as the last one left it; enemies come back for everybody (finding 1848)
      const k = `${cell}: ${d}`; differs.set(k, (differs.get(k) ?? 0) + 1); }
    clean(u);
  };
  for (const cell of clear.keys()) await Promise.all([...rest, last].map((u) => saw(u, cell)));
  for (const [cell, seen] of inCreation) for (const s of seen) for (const d of other(seen[0]!, s)) differs.set(`in creation, ${cell}: ${d}`, 1 + (differs.get(`in creation, ${cell}: ${d}`) ?? 0));
  // Everybody talks to everybody at once.
  let talks = 0;
  for (const [cell, things] of cells) for (const t of things) {
    if (t.type !== 'NPC_' || t.fight >= 80 || t.id.startsWith('chargen') || t.id === 'processus vitellius' || cell === OFFICE || cell === SHIP || clear.get(cell)!.disabled.includes(t.key)) continue;
    await Promise.all([...rest, last].map(async (u) => {
      if (u.cell !== cell) await enter(u, cell);
      await beside(u, t); talks++;
      const a = await speak(u, t);
      if (a?.['granted'] !== true) wrong.push(`${t.id} does not talk to ${u.name}: ${String(a?.['reason'] ?? 'no answer')}`);
      clean(u);
    }));
  }
  for (const [cell, things] of cells) {
    if (cell === OFFICE || cell === SHIP) continue;
    await enter(last, cell); clean(last);
    for (const t of things) {
      if (t.type === 'NPC_' || t.type === 'CREA' || t.type === 'DOOR') continue;
      await beside(last, t);
      if (t.type === 'CONT') { if (t.items.length) { const no = await empty(last, t); if (no.length) wrong.push(`the last, ${t.id} in ${cell}: ${no.slice(0, 2).join(', ')}`); } } else { const no = await take(last, t); if (no) wrong.push(`the last, ${t.id} in ${cell}: ${no}`); }
      clean(last);
    }
  }
  // Arrille's shop with everybody in it: each buys a sword out of his crate, a drink and jerky, and sells a dagger.
  const shop = { sword: 0, dagger: 0, jerky: 0, paid: 0, purse: 0 }, arrille = cells.get(SHOP)!.find((t) => t.id === 'arrille')!, crate = cells.get(SHOP)!.find((t) => t.index === 331576)!;
  const opOn = (u: Soul, t: Thing, body: J): (() => J | undefined) => { const opId = ++op; u.c.sendEvent('ContainerOpRequest', { ref: wire(t), cellKey: t.cell, opId, ...body } as never); return () => evs(u.c, 'ContainerOpResult').find((e) => e['opId'] === opId); };
  const look = async (u: Soul): Promise<number> => {
    const n = evs(u.c, 'ContainerState').length;
    u.c.sendEvent('ContainerOpen', { ref: wire(arrille), cellKey: SHOP, contents: arrille.items, gold: arrille.gold } as never);
    await fence(u.c); await obey(); await until(() => evs(u.c, 'ContainerState').length > n, 5000);
    return Number(evs(u.c, 'ContainerState').at(-1)?.['gold']);
  };
  const buyers = [...rest]; // (the last has emptied the crate)
  await Promise.all(buyers.map(async (u) => {
    await enter(u, SHOP); await beside(u, arrille); clean(u);
    u.body.give('iron dagger', 1); u.tick(); await u.settle();
    u.c.sendEvent('DialogueLock', { ref: wire(arrille), cellKey: SHOP, want: true });
    const purse = await look(u);
    if (purse !== arrille.gold) wrong.push(`Arrille has ${purse} gold for ${u.name}, not ${arrille.gold}`);
    u.c.sendEvent('ContainerOpen', { ref: wire(crate), cellKey: SHOP, contents: crate.items });
    await fence(u.c); await obey();
    const deal = async (gold: number, got: Item[], gave: Item[], ops: (() => J | undefined)[]): Promise<boolean[]> => {
      await until(() => ops.every((o) => o() !== undefined), 5000);
      for (const [i, g] of [...got, ...gave].entries()) if (ops[i]!()?.['ok'] === true) u.body.give(g.id, i < got.length ? g.n : -g.n);
      return ops.map((o) => o()?.['ok'] === true);
    };
    const buy = [{ id: 'iron longsword', n: 1 }];
    u.c.sendEvent('BarterDone', { ref: wire(arrille), cellKey: SHOP, got: buy, gave: [], gold: -50 } as never);
    const a = await deal(-50, buy, [], [opOn(u, crate, { op: 'take', itemId: 'iron longsword', n: 1 }), opOn(u, arrille, { op: 'gold', goldDelta: 50 })]);
    if (a[0]) { shop.sword++; u.body.give('gold_001', -50); } else wrong.push(`${u.name} gets no sword at Arrille's`);
    if (a[1]) shop.paid++; else wrong.push(`${u.name}'s 50 gold are not taken into the purse`);
    u.tick(); await u.settle();
    const sold = [{ id: 'iron dagger', n: 1 }];
    u.c.sendEvent('BarterDone', { ref: wire(arrille), cellKey: SHOP, got: [], gave: sold, gold: 5 } as never);
    const b = await deal(5, [], sold, [opOn(u, arrille, { op: 'put', itemId: 'iron dagger', n: 1 }), opOn(u, arrille, { op: 'gold', goldDelta: -5 })]);
    if (b[0] && b[1]) { shop.dagger++; u.body.give('gold_001', 5); } else wrong.push(`${u.name} cannot sell a dagger to Arrille: ${b.join(', ')}`);
    const c = await deal(0, [{ id: 'ingred_scrib_jerky_01', n: 1 }], [], [opOn(u, arrille, { op: 'take', itemId: 'ingred_scrib_jerky_01', n: 1 })]);
    if (c[0]) shop.jerky++;
    const now = await look(u);
    if (now === arrille.gold + 45) shop.purse++; else wrong.push(`Arrille's purse for ${u.name}: ${now}, not ${arrille.gold + 45}`);
    u.c.sendEvent('DialogueLock', { ref: wire(arrille), cellKey: SHOP, want: false }); u.tick(); clean(u);
  }));
  notes.push(`${buyers.length} in Arrille's shop at once: ${JSON.stringify(shop)} (what he always has in stock is finding 1960)`);
  // The strider: everybody asks for Balmora at once, pays and arrives.
  const strider = [...cells.values()].flat().find((t) => t.id === 'darvame hleran')!;
  let rode = 0;
  await Promise.all([...rest, last].map(async (u) => {
    await enter(u, strider.cell); await beside(u, strider); clean(u);
    if ((await (async () => { const n = evs(u.c, 'DialogueLockResult').length; u.c.sendEvent('DialogueLock', { ref: wire(strider), cellKey: strider.cell, want: true }); await until(() => evs(u.c, 'DialogueLockResult').length > n, 5000); return evs(u.c, 'DialogueLockResult')[n]; })())?.['granted'] !== true) { wrong.push(`the strider does not answer ${u.name}`); return; }
    u.c.sendEvent('ContainerOpen', { ref: wire(strider), cellKey: strider.cell, contents: strider.items, gold: strider.gold } as never); await fence(u.c); await obey();
    u.c.sendCellChange('-3,-3', -21278, -17766, 536); // (the fare goes out one frame behind the trip)
    const fare = opOn(u, strider, { op: 'gold', goldDelta: 14, fee: true });
    await until(() => fare() !== undefined, 5000); await fence(u.c);
    if (fare()?.['ok'] !== true) wrong.push(`${u.name}'s fare: ${String(fare()?.['reason'] ?? 'no answer')}`);
    if (u.me.cellKey !== '-3,-3') wrong.push(`${u.name} is not in Balmora but in ${u.me.cellKey}`); else rode++;
    u.cell = '-3,-3';
  }));
  notes.push(`${rode} rode to Balmora at once`, `shared by all: ${[...shared].join(' | ')}`);
  for (const [d, n] of differs) wrong.push(`for ${n}: ${d}`);
  const stack = Math.max(...landed.values()); // one keeps the door's own spot, the others go round the nineteen
  notes.push(`the ${PEOPLE - WORST} who stepped out together stood on ${landed.size} spots, ${stack} at most on one`);
  if (stack > Math.ceil((PEOPLE - WORST) / 19)) wrong.push(`${stack} new players stand on one spot`);
  console.log(`# ${PEOPLE} newcomers, ${cells.size} places; the worst ten: ${JSON.stringify(did)}; ${talks} talks; wrong: ${wrong.length}`);
  for (const n of notes.slice(0, 40)) console.log(`# ${n}`);
  if (process.env.OMW_ROOM_OUT) writeFileSync(`${process.env.OMW_ROOM_OUT}.txt`, [...wrong, '', ...notes].join('\n'));
  assert.equal(wrong.length, 0, `${wrong.length}: ${wrong.slice(0, 40).join('\n')}`);
});
