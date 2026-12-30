// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2467, the others: EVERYBODY A QUEST MOVES ON FROM WHERE IT HAD BROUGHT THEM, not only Korst. Two friends' pages both report every
// step; after each one of them logs in again. Then the records the version of 9 December left (each step filed where it was reported), healed at the
// login. With the tables of the retail files when OMW_RETAIL_TABLES names their directory, else with small ones that say the same of these people.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { Fact } from '../src/phase/facts';
import { LIVE_RECORDS } from './liverecords2467';

type Pos = [number, number, number];
/** One step: the stage it belongs to, the cell the person stands in, where the script puts them. */
type Leg = [quest: string, index: number, from: string, to: string, pos: Pos];
interface Person { who: string; ref: string; id: string; home: string; brought: string[]; off?: [quest: string, index: number]; asWas?: true; legs: Leg[] }
// `off`: switched off in the shared world until this stage. `asWas`: not on the server's list (HEALED_MOVES), the old record stays as it is: it does
// not say for certain where they are (a walk that ended in a cell the tables do not know), or there is nothing to heal.
const COLONY = '-25,19', EAST = '-24,19', TENT = '-22,16', SHRINE = 'fort frostmoth, imperial cult shrine';
const BAZAAR = 'mournhold, great bazaar', GODS = 'mournhold, godsreach', TRADER = 'mournhold, trader', COURT = 'mournhold, temple courtyard';
const BAR = 'raven rock, bar', MINE = 'raven rock, mine', THRONE = 'mournhold, royal palace throne room', GUAR = 'mournhold, the winged guar';
const PAIR: Pos = [700.13, -1140.73, 284.33], HERS: Pos = [620.13, -1160.73, 284.33], BACK: Pos = [-3328.02, 280.33, 85.97];
/** A worker of CO_1: led from the tents to the colony (`at`: where the walk ended), set to their place by ColonyTimer, later into their house. */
const worker = (who: string, ref: string, at: string, end: Pos, place: Pos, house: string, bed: Pos): Person => ({ who, ref, id: who.toLowerCase(), home: TENT, brought: [COLONY, house], asWas: true,
  legs: [['co_1', 50, TENT, at, end], ['co_1', 50, at, COLONY, place], ['co_12a', 10, COLONY, house, bed]] });
const guard = (who: string, ref: string, id: string, hired: Pos, watch: Pos, mine: Pos): Person => ({ who, ref, id, home: COLONY, brought: [EAST], off: ['co_11', 70], asWas: true,
  legs: [['co_12a', 10, COLONY, COLONY, watch], ['co_13', 5, COLONY, COLONY, mine], ['colony_update', 70, COLONY, EAST, hired]] });
const carnius = (where: string, cell: string, pos: Pos): Person => ({ who: `Carnius Magius (${where})`, ref: 'c:25972:2', id: 'carnius magius', home: SHRINE, brought: ['-23,20', '-27,21', '-19,20'],
  legs: [['co_9', 10, SHRINE, cell, pos], ['co_9', 60, cell, SHRINE, [3514.625, 4643.781, 16470.652]]] });
const suitor = (who: string, ref: string, home: string, index: number, back: Pos): Person => ({ who, ref, id: who.toLowerCase(), home, brought: [GODS],
  legs: [['ms_matchmaker', index, home, GODS, PAIR], ['ms_matchmaker', index, GODS, home, back]] });
const GROUPS: Record<string, Person[]> = {
  'Raven Rock': [
    worker('Gidar Verothan', 'c:8290:2', COLONY, [-200000, 161000, 1000], [-199611.578, 160405.984, 997.603], "raven rock, gidar verothan's house", [-195.465, -9.815, 137.121]),
    worker('Gamin Girith', 'c:8291:2', '-25,20', [-200000, 165000, 1000], [-198769.141, 160514.844, 966.327], 'raven rock, mine entrance', [327.068, -25, 135.6]),
    worker('Sabinus Oranius', 'c:8292:2', '-24,20', [-196000, 165000, 1000], [-199492.266, 161656.625, 1133.826], "raven rock, sabinus oranius' house", [-91.973, -66.313, 164.14]),
    { who: 'Apronia Alfena', ref: 'c:9097:2', id: 'apronia alfena', home: '-27,21', brought: [BAR], asWas: true, legs: [['co_3', 30, '-27,21', COLONY, [-200100, 161100, 1000]], ['co_12a', 10, COLONY, BAR, [846.221, 486.647, 179.991]]] },
    { who: 'Aldam Berendus', ref: 'c:11405:2', id: 'aldam berendus', home: MINE, brought: [COLONY], off: ['co_5', 70], asWas: true, legs: [['co_13', 5, MINE, MINE, [8897.528, 3510.417, 11705.305]], ['colony_update', 70, MINE, COLONY, [-197491.906, 160314.453, 893.186]]] },
    { who: 'Unel Lloran', ref: 'c:33348:2', id: 'unel lloran', home: BAR, brought: [MINE], off: ['co_10', 10], asWas: true, legs: [['co_13', 5, BAR, MINE, [8800, 3500, 11705]]] },
    guard('Afer Flaccus, guard', 'c:29541:2', 'afer flaccus_guard', [-191427.359, 160908, 1727.809], [-199694.875, 160428.859, 929.144], [-200074.125, 160498.563, 1009.72]),
    guard('Garnas Uvalen, guard', 'c:25964:2', 'garnas uvalen_guard', [-193640.766, 160407.609, 1036.335], [-199844.016, 160130.328, 929.144], [-198023.156, 160836.078, 975.195]),
    { who: 'Gratian Caerellius, guard', ref: 'c:25965:2', id: 'gratian caerellius_guar', home: COLONY, brought: [], off: ['co_11', 70], asWas: true, legs: [['co_13', 5, COLONY, COLONY, [-198008.531, 161170.922, 975.195]], ['colony_update', 70, COLONY, COLONY, [-198903.063, 160203.422, 1043.582]]] },
  ],
  'CO_9, MS_MatchMaker, TR_Champion': [
    { who: 'Korst Wind-Eye', ref: 'c:11561:2', id: 'korst wind-eye', home: "skaal village, shaman's hut", brought: ['-20,23'], legs: [['bm_draugr', 20, "skaal village, shaman's hut", '-20,23', [-158513, 195175, 90]], ['bm_skaalattack', 30, '-20,23', '-20,25', [-159017, 212262, 2949]]] },
    carnius('Brodir Grove', '-23,20', [-182810.047, 170592.203, 999.986]), carnius('Hirstaang Forest', '-27,21', [-215704.859, 178240.875, 455.276]), carnius('Isinfier Plains', '-19,20', [-151707.906, 164880.609, 205.601]),
    suitor('Fons Beren', 'c:13785:1', BAZAAR, 90, [2958.76, 581.12, 336.79]), suitor('Sunel Hlas', 'c:13788:1', TRADER, 100, [5.56, 430.66, -306.69]), suitor('Goval Ralen', 'c:13787:1', COURT, 110, [-3731.789, -1848.759, 248.15]),
    { who: 'Marena Gilnith (home)', ref: 'c:13786:1', id: 'marena gilnith', home: BAZAAR, brought: [GODS, TRADER], legs: [['ms_matchmaker', 110, BAZAAR, GODS, HERS], ['ms_matchmaker', 118, GODS, BAZAAR, BACK]] },
    { who: 'Marena Gilnith (by the trader)', ref: 'c:13786:1', id: 'marena gilnith', home: BAZAAR, brought: [GODS, TRADER], legs: [['ms_matchmaker', 118, BAZAAR, GODS, HERS], ['ms_matchmaker', 118, GODS, TRADER, [141.978, 343.881, -34.29]], ['ms_matchmaker', 118, TRADER, BAZAAR, BACK]] },
    { who: 'Karrod', ref: 'c:21611:1', id: 'karrod', home: THRONE, brought: [GUAR], legs: [['tr_champion', 20, THRONE, GUAR, [-37.431, 180.252, 134.399]], ['tr_champion', 20, GUAR, THRONE, [111.062, -76.603, -68.484]]] },
  ],
  'A2_4_MiloGone, HH_BeroSupport, TG_SS_GreedySlaver': [
    { who: 'Mehra Milo', ref: 'c:294923:0', id: 'mehra milo', home: 'vivec, library of vivec', brought: ['ministry of truth, holding cells','holamayan monastery'], legs: [['a2_4_milogone', 1, 'vivec, library of vivec', 'ministry of truth, holding cells', [-680,-363,88]], ['a2_4_milogone', 20, 'ministry of truth, holding cells', 'holamayan monastery', [1207,372,-592]]] },
    { who: 'Garding', ref: 'c:241626:0', id: 'garding', home: 'vivec, st. olms haunted manor', brought: ['vivec, arena pit'], legs: [['hh_berosupport', 50, 'vivec, st. olms haunted manor', 'vivec, arena pit', [1,1,-325]], ['hh_berosupport', 70, 'vivec, arena pit', 'vivec, st. olms haunted manor', [8090,698,-500]]] },
    { who: 'Brallion', ref: 'c:359946:0', id: 'brallion', home: '17,4', brought: ["sadrith mora, fara's hole in the wall"], legs: [['tg_ss_greedyslaver', 10, '17,4', "sadrith mora, fara's hole in the wall", [80,100,140]], ['tg_ss_greedyslaver', 50, "sadrith mora, fara's hole in the wall", '17,4', [145980.75,38996.141,911.657]]] },
  ],
};
const M = [{ name: 'Morrowind.esm', size: 79837557, idx: 0 }, { name: 'Tribunal.esm', size: 4565686, idx: 1 }, { name: 'Bloodmoon.esm', size: 9631798, idx: 2 }];
const PASS = 'peer-secret-1', settle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const wire = (ref: string) => { const [, i, f] = ref.split(':'); return { __refnum: { index: Number(i), contentFile: Number(f) } }; };
const note = (...x: unknown[]) => { if (process.env.OUT) appendFileSync(process.env.OUT, `${x.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' | ')}\n`); };
const centre = (cell: string): [number, number] => (/^-?\d+,-?\d+$/.test(cell) ? cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number] : [0, 0]);

function smallTables(): string {
  const dir = tmpDataDir(), refs: Record<string, Record<string, unknown>> = {}, all = Object.values(GROUPS).flat();
  for (const p of all) {
    (refs[p.home] ??= {})[p.ref] = { id: p.id, ops: ['move', 'enable'], stages: p.legs.map((l) => `${l[0]}:${l[1]}`) };
    for (const c of p.brought) (refs[c] ??= {})[p.ref] = { id: p.id, ops: ['move'], stages: [], home: p.home };
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify(refs));
  // The steps with their stages: what a friend who has come to the same one shares.
  const stages: Record<string, unknown[]> = {}, quests: Record<string, { name: string; kind: string; stages: number[] }> = {};
  for (const p of all) for (const [quest, index, , to, pos] of p.legs) {
    const args = [...pos.map(String), '0', ...(/^-?\d+,-?\d+$/.test(to) ? [] : [to])];
    (stages[`${quest}:${index}`] ??= []).push({ op: 'move', cmd: args.length > 4 ? 'positioncell' : 'position', args, source: 'script:s', site: 'script:s:1', target: p.id });
    const q = (quests[quest] ??= { name: quest, kind: 'misc', stages: [] });
    if (!q.stages.includes(index)) q.stages.push(index);
  }
  writeFileSync(pathJoin(dir, 'phase-ref-effects.json'), JSON.stringify({ stages, unattributed: [], writers: {} }));
  writeFileSync(pathJoin(dir, 'phase-quests.json'), JSON.stringify(quests));
  return dir;
}
const TABLES = process.env.OMW_RETAIL_TABLES ?? smallTables();
interface Who { c: TestClient; name: string; charId: string }
async function world(t: TestContext, dataDir = tmpDataDir()) {
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = TABLES;
  const server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 600 }, time: { scale: 0 } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let closed = false;
  const stop = async () => { if (!closed) { closed = true; clearInterval(awake); await server.flush(); await server.close(); } };
  const awake = setInterval(() => { for (const p of server.roster.inWorld()) p.lastInputAt = p.lastActivityAt = Date.now(); }, 200);
  t.after(stop);
  const go = async (c: TestClient, name: string, cell: string) => {
    c.sendCellChange(cell, ...centre(cell), 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), `${name} in ${cell}`);
  };
  const join = async (name: string, existing = false, cell = '-30,10'): Promise<Who> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name, 'hunter22', M); else await c.joinAsNew(name, 'hunter22', M);
    c.sendEvent('ChargenComplete', {});
    await go(c, name, cell);
    return { c, name, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  return { server, dataDir, stop, join, go };
}
type World = Awaited<ReturnType<typeof world>>;
let marks = 0;
/** Until the server has read everything this one sent so far, however loaded the machine is. */
const read = async (w: World, f: Who) => {
  const questId = `mark_${++marks}`;
  f.c.sendEvent('JournalEntry', { questId, index: 1 });
  for (const end = Date.now() + 15_000; w.server.playerStore.getCached(f.charId)?.journal?.[questId] !== 1; await settle(20)) assert.ok(Date.now() < end, `${f.name} was read`);
};
/** undefined as soon as `look` finds nothing wrong; else what is still wrong after four seconds. */
const settled = async (look: () => string | undefined): Promise<string | undefined> => {
  for (const end = Date.now() + 4000; ;) { const x = look(); if (x === undefined || Date.now() > end) return x; await settle(100); }
};
const own = (w: World, f: Who, ref: string): Record<string, Fact> =>
  Object.fromEntries(Object.entries(w.server.playerStore.getCached(f.charId)?.facts ?? {}).flatMap(([c, v]) => (v[ref] ? [[c, v[ref]]] : [])));
/** Where a page that has just come to `cell` is told the person is: from which home, where. */
const shown = (f: Who, cell: string, ref: string): { from?: string; at?: number[]; off?: boolean } => {
  const s = f.c.inbox.events.filter((e) => e.name === 'WorldCellState').map((e) => e.value as Record<string, unknown>).filter((b) => b['cellKey'] === cell).at(-1);
  const far = (s?.['foreign'] as Record<string, { from: string; x: number; y: number; z: number }> | undefined)?.[ref], near = (s?.['moved'] as Record<string, { x: number; y: number; z: number }> | undefined)?.[ref];
  const p = far ?? near;
  return { ...(far ? { from: far.from } : {}), ...(p ? { at: [p.x, p.y, p.z] } : {}), ...(((s?.['disabled'] as string[] | undefined) ?? []).includes(ref) ? { off: true } : {}) };
};
/** One fact, under their home, at the step's place; the page that has just come there finds them. */
function wrong(w: World, f: Who, p: Person, [, , , to, pos]: Leg): string | undefined {
  const facts = own(w, f, p.ref), s = shown(f, to, p.ref), m = Object.values(facts)[0] as Extract<Fact, { t: 'moved' }> | undefined;
  const bad = Object.keys(facts).join() !== p.home || m?.t !== 'moved' || m.cell !== to || m.pos.join() !== pos.join() ? 'facts' : undefined;
  const near = s.at !== undefined && Math.hypot(...s.at.map((v, i) => v - pos[i]!)) < 1;
  const unseen = to === p.home ? (s.off || s.from !== undefined ? 'hidden or foreign at home' : undefined) : s.from !== p.home || !near ? 'not found' : undefined;
  note(`${p.who} -> ${to}`, bad ?? 'one fact', unseen ?? 'found', facts, s);
  return bad || unseen ? `${p.who} -> ${to}: ${[bad, unseen].filter(Boolean).join(', ')} ${JSON.stringify(facts)} ${JSON.stringify(s)}` : undefined;
}
const switchedOff = async (w: World, p: Person) => {
  const cells = (w.server.world as unknown as { cells: { get(c: string): Promise<{ enabled?: Record<string, boolean> }>; markDirty(c: string): void } }).cells;
  ((await cells.get(p.home)).enabled ??= {})[p.ref] = false;
  cells.markDirty(p.home);
};
/** Off in the shared world, and on for whoever has come to that stage. */
const hire = async (w: World, all: Who[], people: Person[]) => {
  for (const p of people) if (p.off) {
    await switchedOff(w, p);
    for (const f of all) f.c.sendEvent('JournalEntry', { questId: p.off[0], index: p.off[1] });
    for (const f of all) {
      await w.go(f.c, f.name, p.home);
      f.c.sendEvent('ObjectEnabled', { ref: wire(p.ref), cellKey: p.home, enabled: true, script: '@dialogue:falco galenus' });
    }
    for (const f of all) await read(w, f);
  }
};

for (const [group, people] of Object.entries(GROUPS)) {
  test(`finding 2467, ${group}: two friends' pages both report each step, and whoever logs in again finds the person`, async (t) => {
    const w = await world(t), a = await w.join('Avis');
    let b = await w.join('Brannoc');
    const by = (f: Who) => w.server.roster.inWorld().find((p) => p.name === f.name)!;
    w.server.social.partyInvite(by(a), by(b).accountKey); w.server.social.partyAccept(by(b), by(a).accountKey);
    await hire(w, [a, b], people);
    const bad: string[] = [];
    for (const p of people) for (const leg of p.legs) {
      const [quest, index, from, to, pos] = leg;
      for (const f of [a, b]) f.c.sendEvent('JournalEntry', { questId: quest, index });
      for (const f of [a, b]) await w.go(f.c, f.name, from);
      for (const f of [a, b]) await read(w, f);
      for (const f of [a, b]) f.c.sendEvent('ScriptEffect', { ref: wire(p.ref), cellKey: from, kind: 'move', args: { x: pos[0], y: pos[1], z: pos[2], rotZ: 0, destCellKey: to }, script: 's' });
      for (const f of [a, b]) await read(w, f);
      b.c.close(); await settle(150);
      b = await w.join('Brannoc', true, to);
      const x = await settled(() => wrong(w, b, p, leg));
      if (x) bad.push(x);
    }
    assert.deepEqual(bad, []);
  });

  test(`finding 2467, ${group}: the records of the version of 9 December are healed at the login`, async (t) => {
    const w = await world(t), who: { f: Who; p: Person; n: number }[] = [];
    for (const p of people) for (let n = 1; n <= p.legs.length; n++) {
      const f = await w.join(`H${who.length}`), facts = structuredClone(LIVE_RECORDS[p.who]![n - 1]!);
      w.server.playerStore.update(f.charId, (d) => { d.facts = facts; d.appearance = { name: f.name } as never; }, 'now');
      f.c.close();
      who.push({ f, p, n });
    }
    for (const p of people) if (p.off) await switchedOff(w, p);
    await w.stop();
    const r = await world(t, w.dataDir), bad: string[] = [];
    for (const { f, p, n } of who) {
      const leg = p.legs[n - 1]!, back = await r.join(f.name, true, leg[3]);
      if (p.asWas) {
        const left = own(r, back, p.ref);
        for (const [cell, m] of Object.entries(LIVE_RECORDS[p.who]![n - 1]!)) assert.equal((left[cell] as { cell?: string } | undefined)?.cell, (m[p.ref] as { cell?: string }).cell, `${p.who}, step ${n}: as it was`);
      } else {
        const x = await settled(() => wrong(r, back, p, leg));
        if (x) bad.push(x);
      }
      back.c.close(); await settle(150);
      if (p.asWas) continue;
      const again = await r.join(f.name, true, leg[3]), y = await settled(() => wrong(r, again, p, leg));
      if (y) bad.push(`second login: ${y}`);
      again.c.close();
    }
    assert.deepEqual(bad, []);
  });
}

test('finding 2467: a healing that fails does not cost the login, and the next login heals', async (t) => {
  const p = Object.values(GROUPS).flat().find((x) => x.who === 'Korst Wind-Eye')!, n = p.legs.length, leg = p.legs[n - 1]!, old = LIVE_RECORDS[p.who]![n - 1]!;
  const w = await world(t), f = await w.join('Avis');
  w.server.playerStore.update(f.charId, (d) => { d.facts = structuredClone(old); d.appearance = { name: f.name } as never; }, 'now');
  f.c.close();
  await w.stop();
  const r = await world(t, w.dataDir), store = r.server.playerStore as unknown as { touchFacts?: unknown };
  store.touchFacts = () => { delete store.touchFacts; throw new Error('test'); }; // once
  const back = await r.join(f.name, true, leg[3]);
  assert.equal(Object.hasOwn(store, 'touchFacts'), false, 'the healing was tried');
  assert.deepEqual(Object.keys(own(r, back, p.ref)).sort(), Object.keys(old).sort(), 'the record is as it was');
  back.c.close(); await settle(150);
  const again = await r.join(f.name, true, leg[3]);
  assert.equal(await settled(() => wrong(r, again, p, leg)), undefined);
});
