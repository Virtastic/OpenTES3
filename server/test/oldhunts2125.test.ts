// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2125 and 2126: A CHARACTER OF THE LIVE BUILD IN THE MIDDLE OF BLOODMOON'S HUNTS. The live build took every enemy a
// script had placed away with its player, and kept nothing of what the leading script knew. The game's own scripts are played here with
// what such a record holds, as it was and as the first login on this build leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { repairStuck, stuckRepairAtLogin, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW, ROOT } from './esmfacts';
import { CellStore } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';
import { groupWorld, settle } from './partygroup';
import { frame, newWorld, parse, type Script, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const TOMB = 'solstheim, tombs of skaalara', LAKE = '-22,23';
const PLACED: Record<string, { cellKey: string; refKey: string }[]> = {
  skaal_hunter2: [1, 2, 3, 4, 5].map((n) => ({ cellKey: TOMB, refKey: `c:${n}:2` })).concat({ cellKey: "mark's script testing cell", refKey: 'c:6:2' }),
  skaal_tracker: [{ cellKey: '-21,23', refKey: 'c:11:2' }], skaal_tracker2: [{ cellKey: LAKE, refKey: 'c:12:2' }], skaal_tracker3: [{ cellKey: LAKE, refKey: 'c:13:2' }] };
const PLACES: Record<string, { cellKey: string; refKey: string }> = { weretrackerscript: { cellKey: LAKE, refKey: 'c:25981:2' }, trackerscript: { cellKey: LAKE, refKey: 'c:25978:2' } };
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: (id) => PLACED[id] ?? [], scriptPlace: (s) => PLACES[s] };
/** The login as the server does it: the first, and the ones after it. */
function login(doc: PlayerDoc, more: Partial<StuckRepairTables> = {}, mode: 'apply' | 'report' = 'apply'): number[] {
  return stuckRepairAtLogin(mode, { ...T, ...more }, 'x', doc, 1, (fn) => fn(doc), () => {}).map((r) => r.finding);
}
const old = (journal: Record<string, number>, globals: Record<string, number> = {}, more: Partial<PlayerDoc> = {}): PlayerDoc => ({ journal, globals, ...more });
const lie = (...refs: string[]): Partial<PlayerDoc> => ({ facts: Object.fromEntries([LAKE, '-21,23', TOMB].map((c) => [c, Object.fromEntries(Object.values(PLACED).flat()
  .filter((r) => r.cellKey === c && refs.includes(r.refKey)).map((r) => [r.refKey, { t: 'dead' as const }]))])) });

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
let texts: Map<string, string> | undefined;
const script = async (id: string): Promise<Script> => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  texts ??= (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!)).scripts;
  return parse(id, texts.get(id)!);
};

/** The hunt to its end with what the record holds: whoever the marker places comes, and is killed. `standing`: the place's own who are alive. */
async function hunt(doc: PlayerDoc, quest: string, marker: string, one: string, standing: number): Promise<number> {
  const lead = await script(marker), foe = await script(one);
  const w = newWorld(Object.entries(doc.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  w.dt = 1;
  w.journal.set(quest, doc.journal![quest]!);
  w.inputs.set('player -> iswerewolf', 1);
  for (const h of ['active_bm_hunter', 'active_bm_skaaltrack']) for (const n of [1, 2, 3]) w.inputs.set(`player -> getdistance ${h}${n}`, 2000 * n);
  for (const far of ['player', 'chest_clawfang_unique', 'ex_bm_tomb_door_skaalara']) w.inputs.set(`getdistance ${far}`, 5000);
  const at = PLACES[marker], own = new Map(Object.entries((at && doc.memberVars?.[at.cellKey]?.[at.refKey]) ?? {}));
  const alive: Map<string, number>[] = Array.from({ length: standing }, () => new Map());
  for (let s = 0; s < 1500 && w.journal.get(quest) === doc.journal![quest]; s++) {
    w.log.length = 0;
    frame(lead, own, w);
    for (const l of w.log) if (/placeatme/i.test(l)) alive.push(new Map());
    for (const m of alive) frame(foe, m, w);
    if (s % 10 !== 9 || alive.length === 0) continue;
    const dying = alive[0]!;
    w.events.add('ondeath'); frame(foe, dying, w); w.events.delete('ondeath'); frame(foe, dying, w);
    alive.shift();
  }
  return w.journal.get(quest)!;
}

test('2125: the tombs of Skaalara: the hunters the live build took away are not waited for any more', { skip }, async () => {
  const end = (d: PlayerDoc) => hunt(d, 'bm_ceremony2', 'hunterscript', 'hunter2script', 0);
  assert.equal(await end(old({ bm_ceremony2: 10 }, { huntersdead: 4, huntercount: 0 })), 50, 'nobody signed out');
  for (const [dead, count] of [[7, 2], [11, 1], [12, 2], [12, 0], [13, -1]] as const) {
    const d = old({ bm_ceremony2: 10 }, { HuntersDead: dead, HunterCount: count });
    if (count !== 0) assert.equal(await end(d), 10, `${dead} dead, ${count} stood: it never ends`);
    assert.deepEqual(login(d), [2125]);
    assert.deepEqual([d.globals!.huntercount, d.globals!.huntersdead], [0, Math.min(dead, 11)]);
    assert.equal(await end(d), 50, `${dead} dead, ${count} stood`);
    d.globals = { huntersdead: 12, huntercount: 1 }; // the hunt goes on here, and one is still to come back (1555)
    assert.deepEqual(login(d), [], 'once: what this build counts is right');
    assert.deepEqual(d.globals, { huntersdead: 12, huntercount: 1 });
  }
  for (const d of [old({ bm_ceremony2: 10 }), old({ bm_ceremony2: 10 }, { huntersdead: 3, huntercount: 0 }), old({ bm_ceremony2: 50 }, { huntersdead: 12, huntercount: 0 }), old({})]) assert.deepEqual(login(d), [], 'nothing to do');
  // A server that was killed, or one that only reported for a while, leaves hunters who really stand: they are in the count.
  const standing = (n: number): Partial<StuckRepairTables> => ({ standing: (ids) => ids.includes('skaal_hunter') ? n : 0 });
  const right = old({ bm_ceremony2: 10 }, { huntersdead: 8, huntercount: 2 });
  assert.deepEqual(login(right, standing(2)), []);
  assert.deepEqual([right.globals, right.huntsSeen], [{ huntersdead: 8, huntercount: 2 }, true]);
  const one = old({ bm_ceremony2: 10 }, { huntersdead: 12, huntercount: 2 });
  assert.deepEqual(login(one, standing(1)), [2125]);
  assert.deepEqual(one.globals, { huntersdead: 12, huntercount: 1 });
  // The world is read for whoever is in a hunt, once; for nobody else: on a release night every login is a first one, and the server waits for each read.
  const reads = (d: PlayerDoc): number => { let n = 0; login(d, { standing: () => { n++; return 0; } }); assert.equal(d.huntsSeen, true); return n; };
  assert.deepEqual([old({}), old({ bm_ceremony2: 10 }), old({ bm_ceremony2: 5, bm_bearhunt2: 5 }, { huntersdead: 2, huntercount: 1, trackersdead: 1, trackercount: 2 }),
    old({ bm_ceremony2: 50, bm_bearhunt2: 30 }, { huntersdead: 12, huntercount: 0, trackersdead: 10, trackercount: 0 }), old({ bm_ceremony2: 10 }, { huntersdead: 7, huntercount: 2 })].map(reads), [0, 0, 0, 0, 1]);
  // Tables that do not know the place (a content list without Bloodmoon): nothing is judged, so a later login has to.
  const blind = old({ bm_ceremony2: 10 }, { huntersdead: 7, huntercount: 2 });
  assert.deepEqual(login(blind, { phaseRefsOf: () => [] }), []);
  assert.equal(blind.huntsSeen, undefined);
  assert.deepEqual(login(blind), [2125]);
  assert.equal(blind.huntsSeen, true);
  const none = old({});
  login(none, { phaseRefsOf: () => [] });
  assert.equal(none.huntsSeen, true, 'who is in no hunt has nothing to judge');
  const helped = old({}, { huntersdead: 12, huntercount: -3 });
  assert.deepEqual(login(helped), [2125], 'a friend\'s hunt before their own (637)');
  assert.deepEqual(helped.globals, { huntersdead: 0 });
});

test('2125: the trackers of the spirit bear: who stands is who the place has of its own', { skip }, async () => {
  const end = (d: PlayerDoc, standing: number) => hunt(d, 'bm_bearhunt2', 'weretrackerscript', 'weretrackerstatscript', standing);
  for (const [dead, count, lying] of [[5, 3, 3], [10, 2, 3], [2, 3, 2], [8, 3, 1], [11, -1, 3]] as const) {
    const d = old({ bm_bearhunt2: 10 }, { trackersdead: dead, trackercount: count }, lie(...['c:11:2', 'c:12:2', 'c:13:2'].slice(0, lying)));
    const lost = structuredClone(d);
    lost.memberVars = { [LAKE]: { 'c:25981:2': { doonce: 1 } } }; // what 1459 alone did
    if (count !== 3 - lying) assert.equal(await end(lost, 3 - lying), 10, `${dead} dead, ${count} counted, ${3 - lying} stand: it never ends`);
    assert.ok(login(d).includes(2125) || count === 3 - lying);
    assert.equal(d.globals!.trackercount, 3 - lying);
    assert.equal(await end(d, 3 - lying), 30, `${dead} dead, ${count} counted, ${3 - lying} stand`);
    assert.deepEqual(login(d), []);
  }
  const helped = old({ bm_bearhunt2: 5 }, { trackersdead: 10, trackercount: -3 });
  assert.deepEqual(login(helped), [2125]);
  helped.journal!.bm_bearhunt2 = 10;
  assert.deepEqual(login(helped), [], 'and the marker still has to count its first three');
  assert.equal(await end(helped, 3), 30);
  const unknown = old({ bm_bearhunt2: 10 }, { trackersdead: 5, trackercount: 2 });
  assert.ok(!repairStuck({ ...T, phaseRefsOf: () => [] }, unknown, 1).some((r) => r.finding === 2125), 'a place the tables do not know');
});

test('2126: the Ristaag goes on where the journal says, with nobody who is dead asked to walk', { skip }, async () => {
  const s = await script('trackerscript');
  /** Rolf walks and talks, his friends are dead from the scene on in which they die, three werewolves come and are killed, the bear has its heart. */
  const ristaag = (doc: PlayerDoc): number => {
    const w: World = newWorld(Object.entries(doc.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v])), own = new Map(Object.entries(doc.memberVars?.[LAKE]?.['c:25978:2'] ?? {}));
    const start = doc.journal!.bm_bearhunt1!;
    w.journal.set('bm_bearhunt1', start);
    w.inputs.set('player -> getdistance rolf long-tooth', 100);
    for (let i = 0; i < 400 && w.journal.get('bm_bearhunt1')! < 80; i++) {
      const j = w.journal.get('bm_bearhunt1')!;
      // Who is dead arrives nowhere.
      w.inputs.set('sattir the bold -> getaipackagedone', Number(j < 30)); w.inputs.set('grerid axe-wife -> getaipackagedone', Number(j < 50));
      if (j >= 70) w.inputs.set('player -> getitemcount bm_bearheart_unique', 1);
      w.log.length = 0;
      frame(s, own, w);
      if (w.log.some((l) => /placeatpc/i.test(l))) w.globals.set('werebdead', (w.globals.get('werebdead') ?? 0) + 1);
      const now = w.journal.get('bm_bearhunt1')!; // the lines Rolf says
      if (now === 25 && own.get('state') === 20) w.journal.set('bm_bearhunt1', 30);
      else if ((now === 30 || now === 40) && i % 5 === 4) w.journal.set('bm_bearhunt1', now === 30 ? 40 : 45);
      else if (now === 45 && own.get('state') === 50) w.journal.set('bm_bearhunt1', 50);
      else if ((now === 50 || now === 55) && i % 5 === 4) w.journal.set('bm_bearhunt1', now === 50 ? 55 : 60);
    }
    return w.journal.get('bm_bearhunt1')!;
  };
  assert.equal(ristaag(old({ bm_bearhunt1: 25 })), 80, 'nobody signed out');
  for (const stage of [30, 40, 45, 50, 55, 60, 70]) {
    const d = old({ bm_bearhunt1: stage }, stage === 60 ? { werebdead: 2, trackerpause: 1 } : {});
    assert.ok(ristaag(structuredClone(d)) < 80, `${stage}: as it was, it never ends`);
    assert.deepEqual(login(d), [2126]);
    assert.equal(ristaag(d), 80, `${stage}`);
    assert.deepEqual(login(d), [], 'once');
  }
  for (const stage of [10, 25, 80, 100]) assert.deepEqual(login(old({ bm_bearhunt1: stage })), [], `${stage}: nothing to do`);
  assert.deepEqual(login(old({ bm_bearhunt1: 60 }, {}, { memberVars: { [LAKE]: { 'c:25978:2': { state: 80, moving: 10 } } } })), [], 'it is under way');
});

test('2127: rolled back and released again: the hunters the old build took away meanwhile are counted anew', async (t) => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { main } = await import('../tools/after-rollback.mjs') as { main(argv: string[]): number };
  const out = tmpDataDir(), copy = join(out, 'copy.db'), CELL = TOMB;
  const tables = { 'script-classes.json': {
    hunterscript: { run: 'client', analysis: { globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } },
    hunter2script: { run: 'client', attachedTo: ['skaal_hunter'], analysis: { onDeath: true, globalsRead: ['huntercount'], globalsWritten: ['huntercount'] } } } };
  const refs = { [TOMB]: { 'c:1:0': { id: 'skaal_hunter2', stages: ['bm_ceremony2:10'], ops: ['enable'] } } };
  const world = (again?: string) => groupWorld(t, { sharing: { scriptClasses: true } }, refs, tables, again);
  const w = await world(), dir = join(out, 'data'), ids: Record<string, string> = {};
  w.peer.sendCellChange(CELL, 0, 0, 0);
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  for (const name of ['Hunter', 'Stayer', 'Done']) { // Stayer's hunter is still there after the rollback; Done has ended the hunt
    const f = await w.join(name);
    ids[name] = f.charId;
    f.c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'h', isMale: true, class: 'warrior', birthsign: 'the lover', name });
    await settle();
    w.server.playerStore.update(f.charId, (d) => { d.journal = { bm_ceremony2: name === 'Done' ? 50 : 10 }; d.globals = { huntersdead: 7, huntercount: 0 }; }, 'now');
    await w.walk(f, CELL);
    f.c.sendEvent('ObjectSpawnRequest', { tempId: 0, recordId: 'skaal_hunter', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    await settle();
    w.peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + f.id, recordId: 'skaal_hunter', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true, forId: f.id });
    f.c.sendEvent('GlobalVarUpdate', { name: 'huntercount', value: 1 });
    await settle(400);
  }
  await w.stop();
  cpSync(w.dataDir, dir, { recursive: true }); // the process of the stopped server has not ended here, and the tool wants the files alone
  const players = () => { const db = new DatabaseSync(join(dir, 'players.db')); try { return Object.fromEntries(Object.entries(ids).map(([n, id]) => [n, JSON.parse((db.prepare('SELECT doc FROM players WHERE key = ?').get(id) as { doc: string }).doc) as PlayerDoc])); } finally { db.close(); } };
  const standing = (edit?: (placed: Record<string, { owner: { charId: string } }>) => void): string[] => {
    const db = new DatabaseSync(join(dir, 'world', 'world.db'));
    try {
      const cell = JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL) as { doc: string }).doc) as { placed: Record<string, { owner: { charId: string } }> };
      if (edit) { edit(cell.placed); db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?').run(JSON.stringify(cell), CELL); }
      return Object.values(cell.placed).map((p) => Object.keys(ids).find((n) => ids[n] === p.owner.charId)!).sort();
    } finally { db.close(); }
  };
  assert.deepEqual(standing(), ['Done', 'Hunter', 'Stayer']);
  assert.deepEqual([players()['Hunter']!.huntsSeen, players()['Hunter']!.globals!.huntercount], [true, 1]);
  assert.equal(main(['--copy', '--data', dir, '--out', copy]), 0);
  // 8093645c, once anybody enters the place: a script's enemy whose character is away goes (sweepPrivateSpawnsOnly there), the count stays.
  standing((placed) => { for (const [k, p] of Object.entries(placed)) if (p.owner.charId === ids['Hunter']) delete placed[k]; });
  const before = players();
  assert.equal(main(['--before', copy, '--data', dir]), 0);
  assert.deepEqual([JSON.stringify(players()), standing()], [JSON.stringify(before), ['Done', 'Stayer']], 'the dry run writes nothing');
  assert.equal(main(['--before', copy, '--data', dir, '--apply', '--backup-dir', out]), 0);
  assert.deepEqual(standing(), ['Done', 'Stayer'], 'whoever stands is counted');
  assert.equal(players()['Done']!.huntsSeen, true, 'whose hunt has ended is left alone');
  const again = await world(dir);
  for (const name of ['Hunter', 'Stayer']) await again.join(name, true);
  for (const name of ['Hunter', 'Stayer']) assert.deepEqual([again.server.playerStore.getCached(ids[name]!)!.globals, again.server.playerStore.getCached(ids[name]!)!.huntsSeen], [{ huntersdead: 7, huntercount: name === 'Stayer' ? 1 : 0 }, true], name);
  await again.stop();
});

test('2127: the Ristaag rolled back with its werewolves on the way begins again from the walk before them', async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { huntsAgain } = await import('../tools/after-rollback.mjs') as { huntsAgain(d: PlayerDoc): string[] };
  const at = (journal: number, state: number): PlayerDoc => old({ BM_BearHunt1: journal }, { werebdead: 1 }, { huntsSeen: true, memberVars: { [LAKE]: { 'c:25978:2': { state, wolfcount: 896, sattirdone: 1 } } } });
  const d = at(60, 80);
  assert.deepEqual(huntsAgain(d), ['bm_bearhunt1']);
  assert.deepEqual(login(d), [2126]);
  assert.deepEqual([d.memberVars![LAKE]!['c:25978:2']!['state'], d.memberVars![LAKE]!['c:25978:2']!['wolfcount'], d.globals!.werebdead], [60, 128, 0]);
  for (const [journal, state] of [[60, 60], [70, 90], [50, 50]] as const) assert.deepEqual(huntsAgain(at(journal, state)), [], `${journal} at ${state}: no werewolf is out`);
});

test('2125: who stands is read from the cells on disk that name the character and a hunter, and from no other', async () => {
  const dir = tmpDataDir();
  await new CellStore(dir, true).close();
  const db = new DatabaseSync(join(dir, 'world', 'world.db')), put = db.prepare('INSERT INTO cells (cellKey, doc) VALUES (?, ?)');
  const row = (recordId: string, owner: object) => ({ recordId, owner: { at: 1, ...owner } });
  put.run(TOMB, JSON.stringify({ placed: { 1: row('Skaal_Hunter', { charId: 'c1a2' }), 2: row('skaal_hunter', { charId: 'lead', by: 'c1a2' }), 3: row('skaal_hunter', { charId: 'c1a2', by: 'other' }),
    4: row('skaal_hunter', { charId: 'c1a2' }), 5: row('skaal_hunter', { charId: 'c1a2', owed: true }), 6: row('rat', { charId: 'c1a2' }) }, actorDeaths: { 4: { deathNo: 1, atH: 1 }, 5: { deathNo: 2, atH: 1 } } }));
  put.run('0,0', '{ "taken by": "c1a2", and this is no JSON: whoever parses it, throws');
  put.run('0,1', '{ "skaal_hunter of": "somebody", nor is this');
  db.close();
  const cells = new CellStore(dir, true);
  assert.equal(cells.standingFor('c1a2', ['skaal_hunter']), 3);
  assert.equal(cells.standingFor('c1a2', ['skaal_tracker', 'skaal_tracker2']), 0);
  await cells.close();
});
