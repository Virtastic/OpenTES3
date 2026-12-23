// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 2125 and 2126: A CHARACTER OF THE LIVE BUILD IN THE MIDDLE OF BLOODMOON'S HUNTS. The live build took every enemy a
// script had placed away with its player, and kept nothing of what the leading script knew. The game's own scripts are played here with
// what such a record holds, as it was and as the first login on this build leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { repairStuck, stuckRepairAtLogin, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW, ROOT } from './esmfacts';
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
function login(doc: PlayerDoc): number[] {
  return stuckRepairAtLogin('apply', T, 'x', doc, 1, (fn) => fn(doc), () => {}).map((r) => r.finding);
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
