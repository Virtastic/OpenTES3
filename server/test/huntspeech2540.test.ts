// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2540: HIRCINE NEVER SPOKE. wildhuntStartScript writes BM_WildHunt 20 and tells Hircine to speak in one run; a page
// closed before it had looked at him kept the stage and "he was told", and not what he was told. The game's own scripts are played.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { repairStuck, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { factsOf, MW } from './esmfacts';
import { groupWorld, settle } from './partygroup';
import { frame, newWorld, parse } from './scriptplay';

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
const ENTRY = 'solstheim, mortrag glacier: entry', HE = 'c:31393:2', FANG = 'tharsten heart-fang2', CARIUS = 'falx carius2';
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, phaseRefsOf: () => [], killedOnce: new Set(), respawnQuestActors: new Set(),
  scriptPlace: (s) => (s === 'hircine1script' ? { cellKey: ENTRY, refKey: HE } : undefined) };
const doc = (stage: number, waking: number, speech?: number, more: PlayerDoc = {}): PlayerDoc => ({ journal: { BM_WildHunt: stage }, scripts: ['wildhuntstartscript'], scriptVars: { wildhuntstartscript: { waking, timer: 5.01 } },
  ...(speech === undefined ? {} : { memberVars: { [ENTRY]: { [HE]: { speech } } } }), ...more });
const fix = (d: PlayerDoc): [number[], PlayerDoc] => { const c = structuredClone(d); return [repairStuck(T, c, 1).map((r) => r.finding), c]; };
const healthy = (why: string, d: PlayerDoc) => assert.deepEqual(fix(d), [[], d], why);

test('finding 2540: he was told to speak and does not know it: at the login he is told again', () => {
  for (const stage of [20, 25]) for (const speech of [undefined, 0]) {
    const [f, d] = fix(doc(stage, 8, speech));
    assert.deepEqual([f, d.memberVars], [[2540], { [ENTRY]: { [HE]: { speech: 1 } } }], `at ${stage}`);
    healthy('once', d);
  }
  healthy('he speaks already', doc(20, 8, 1));
  healthy('his last words', doc(20, 8, 5));
  healthy('the start script has not told him yet: it will', doc(20, 7));
  healthy('a werewolf on the way in', doc(25, 5, 0));
  healthy('he has spoken', doc(30, 8, 6));
  healthy('they have gone on: nobody is stopped by it (below)', doc(50, 8, 0));
  healthy('the hunt is over', doc(100, 9));
  healthy('no start script on record', { journal: { BM_WildHunt: 20 } });
  healthy('he is gone for them', doc(20, 8, 0, { facts: { [ENTRY]: { [HE]: { t: 'disabled' } } } }));
});

test('finding 2540, on the game\'s own scripts: silent without the repair, 30 with it; and whoever walks on without 30 finds Heart-Fang', { skip }, async () => {
  const { scripts, refs } = await factsOf(join(MW!, 'Bloodmoon.esm'));
  const text = (id: string): string => scripts.get(id)!;
  // The start script: the stage, his `speech` and its own `waking` in one run.
  const start = parse('wildhuntstartscript', text('wildhuntstartscript')), own = new Map([['waking', 7]]), w = newWorld();
  w.journal.set('bm_wildhunt', 15);
  frame(start, own, w);
  assert.deepEqual([w.journal.get('bm_wildhunt'), own.get('waking'), w.inputs.get('bm_hircine.speech')], [20, 8, 1]);
  for (let i = 0; i < 200; i++) { w.inputs.delete('bm_hircine.speech'); frame(start, own, w); assert.equal(w.inputs.get('bm_hircine.speech'), undefined, 'it never tells him again'); }
  // Hircine.
  const he = parse('hircine1script', text('hircine1script'));
  const scene = (d: PlayerDoc) => {
    const mine = new Map(Object.entries(d.memberVars?.[ENTRY]?.[HE] ?? {})), v = newWorld();
    v.journal.set('bm_wildhunt', 20);
    for (let i = 0; i < 100; i++) frame(he, mine, v);
    return [v.journal.get('bm_wildhunt'), v.log.some((l) => l.includes('startscript'))];
  };
  assert.deepEqual(scene(doc(20, 8)), [20, false], 'as it was stored: silence for good');
  assert.deepEqual(scene(fix(doc(20, 8))[1]), [30, true], 'and with the repair he says it all');
  // Nothing in the game hides Heart-Fang or Carius of the maze: the two Enables of this script are the only commands on them, so there is
  // nobody to bring back for a character who took the first key (50) without having heard Hircine.
  for (const id of [FANG, CARIUS]) {
    assert.equal(refs.filter((r) => r.id === id).length, 1);
    for (const [name, body] of scripts) {
      for (const l of body.toLowerCase().split(/\r?\n/)) if (l.includes(`"${id}"`) && /disable|setdelete/.test(l.replace(/;.*/, ''))) assert.fail(`${name}: ${l}`);
    }
  }
  for (const s of ['heartfanghuntscript', 'cariushuntscript']) assert.ok(scripts.has(s) && !/^\s*(disable|setdelete)/im.test(text(s)), s);
  const fang = parse('heartfanghuntscript', text('heartfanghuntscript')), his = new Map<string, number>(), v = newWorld();
  v.journal.set('bm_wildhunt', 50); v.inputs.set('getdistance player', 500);
  for (let i = 0; i < 10; i++) frame(fang, his, v);
  assert.ok(v.log.includes('forcegreeting'), 'at 50 he speaks to them: the way on');
});

test('finding 2540, wired: the next page is told that he speaks', async (t) => {
  const g = await groupWorld(t, { sharing: { scriptClasses: true } }, { [ENTRY]: { 'c:31393:0': { id: 'bm_hircine', ops: ['disable'], stages: ['bm_wildhunt:30'] } } }, {
    'script-classes.json': { hircine1script: { run: 'client', why: ['reads-player'], attachedTo: ['bm_hircine'], analysis: { refWrites: ['disable', 'enable'] } } },
    'client-local-refs.json': { [ENTRY]: { 'c:31393:0': 'hircine1script' } } });
  const a = await g.join('Avis');
  g.server.playerStore.update(a.charId, (d) => { d.appearance = { name: 'Avis' } as never; d.journal = { bm_wildhunt: 20 }; d.scripts = ['wildhuntstartscript']; d.scriptVars = { wildhuntstartscript: { waking: 8 } }; });
  a.c.close();
  await settle(300);
  await g.join('Avis', true);
  assert.deepEqual(Object.values(g.server.playerStore.getCached(a.charId)?.memberVars?.[ENTRY] ?? {}), [{ speech: 1 }]);
});
