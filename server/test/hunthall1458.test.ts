// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1457 to 1459: A NEW PAGE IN THE MIDDLE OF A SCENE THAT CANNOT BEGIN TWICE, script classes off. The game's own
// scripts are played here: with an empty memory (as it was), with the memory kept (as it is), and with what the repair at the
// login writes for a character who was stuck before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { repairStuck, type StuckRepairTables } from '../src/core/stuckrepair';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW, ROOT } from './esmfacts';
import { groupWorld, settle } from './partygroup';
import { TestClient } from './helpers';
import { frame, newWorld, parse, type Script, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
const PLACES: Record<string, { cellKey: string; refKey: string }> = {
  tarenscript: { cellKey: 'mournhold, godsreach', refKey: 'c:7702:1' }, hircine2script: { cellKey: 'the hall', refKey: 'c:31424:2' },
  weretrackerscript: { cellKey: '-22,23', refKey: 'c:25981:2' } };
const T: StuckRepairTables = { stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(),
  phaseRefsOf: (id) => (id === 'bm_hircine_spdaspect' ? [{ cellKey: 'the hall', refKey: 'c:31422:2' }] : id.startsWith('bm_hircine') ? [{ cellKey: 'the hall', refKey: 'c:9:2' }] : []),
  scriptPlace: (s) => PLACES[s] };
const repaired = (doc: PlayerDoc): [number[], PlayerDoc] => {
  const d = structuredClone(doc), found = repairStuck(T, d, 1).map((r) => r.finding), after = structuredClone(d);
  assert.deepEqual(repairStuck(T, d, 1), [], 'once');
  assert.deepEqual(d, after);
  return [found, d];
};
const healthy = (why: string, doc: PlayerDoc) => { const d = structuredClone(doc); assert.deepEqual([repairStuck(T, d, 1), d], [[], doc], why); };
const memory = (d: PlayerDoc, script: string): Map<string, number> => new Map(Object.entries(d.memberVars?.[PLACES[script]!.cellKey]?.[PLACES[script]!.refKey] ?? {}));
let texts: Map<string, string> | undefined;
const script = async (id: string): Promise<Script> => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  texts ??= (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!)).scripts;
  return parse(id, texts.get(id)!);
};
const play = (s: Script, own: Map<string, number>, w: World, frames: number) => { for (let i = 0; i < frames; i++) frame(s, own, w); };

test('finding 1458: Hircine asks his question, and the aspect comes, after a reload in the middle', { skip }, async () => {
  const s = await script('hircine2script'), ASPECT = 'bm_hircine_spdaspect';
  const hall = (stage: number): World => { const w = newWorld(); w.journal.set('bm_wildhunt', stage); w.shown.set('self', false); w.shown.set(ASPECT, false); w.inputs.set('getdistance player', 300); return w; };
  const answer = (own: Map<string, number>, w: World): boolean => { play(s, own, w, 20); w.inputs.set('getbuttonpressed', 1); play(s, own, w, 1); w.inputs.set('getbuttonpressed', -1); play(s, own, w, 40); return w.shown.get(ASPECT) === true; };
  assert.ok(answer(new Map(), hall(82)), 'nobody reloads');
  const own = new Map<string, number>(), w = hall(82);
  while (w.journal.get('bm_wildhunt') === 82) frame(s, own, w);
  assert.equal(w.journal.get('bm_wildhunt'), 85);
  assert.equal(own.get('speech'), 10, 'what is filed: his next value stands for the open box');
  assert.equal(answer(new Map(), hall(85)), false, 'an empty memory: he never comes back, and no aspect');
  assert.ok(answer(new Map([['speech', 10]]), hall(85)), 'the memory kept');
  // Characters from before.
  const [f, d] = repaired({ journal: { BM_WildHunt: 85 } });
  assert.deepEqual(f, [1458]);
  assert.ok(answer(memory(d, 'hircine2script'), hall(85)));
  const [f2, d2] = repaired({ journal: { bm_wildhunt: 88 }, memberVars: { 'the hall': { 'c:31424:2': { speech: 6 } } } });
  assert.deepEqual(f2, [1458]);
  const w2 = hall(88);
  play(s, memory(d2, 'hircine2script'), w2, 3);
  assert.equal(w2.shown.get(ASPECT), true, 'the one they chose');
  healthy('he has not begun', { journal: { bm_wildhunt: 82 } });
  healthy('the aspect stands there', { journal: { bm_wildhunt: 88 }, facts: { 'the hall': { 'c:31422:2': { t: 'enabled' } } } });
  healthy('his scene goes on by itself', { journal: { bm_wildhunt: 88 }, memberVars: { 'the hall': { 'c:31424:2': { speech: 13, aspect: 2 } } } });
  healthy('the aspect is dead', { journal: { bm_wildhunt: 93 } });
});

test('finding 1459: a reload in the hunt for the trackers does not count three of them anew', { skip }, async () => {
  const s = await script('weretrackerscript');
  const hunt = (own: Map<string, number>): number => { const w = newWorld([['trackercount', 1], ['trackersdead', 9]]); w.journal.set('bm_bearhunt2', 10); play(s, own, w, 2); return w.globals.get('trackercount')!; };
  assert.equal(hunt(new Map()), 3, 'an empty memory: one stands, three are counted, and the stage waits for none');
  assert.equal(hunt(new Map([['doonce', 1]])), 1, 'the memory kept');
  const [f, d] = repaired({ journal: { BM_BearHunt2: 10 }, globals: { TrackerCount: 1, trackersdead: 9 } });
  assert.deepEqual(f, [1459]);
  assert.equal(hunt(memory(d, 'weretrackerscript')), 1);
  healthy('never been there: the script has to count its first three', { journal: { bm_bearhunt2: 10 } });
  healthy('helped a friend before (637): the same', { journal: { bm_bearhunt2: 10 }, globals: { trackercount: -2 } });
  healthy('over', { journal: { bm_bearhunt2: 30 }, globals: { trackercount: 0 } });
});

test('finding 1457: Taren Andoren is there again for a character who lost him', { skip }, async () => {
  const s = await script('tarenscript');
  const walk = (own: Map<string, number>, shown: boolean): World => { const w = newWorld(); w.journal.set('ms_adulterer', 20); w.shown.set('self', shown); w.inputs.set('gethealth', 100); w.inputs.set('getdistance player', 800); play(s, own, w, 60); return w; };
  const lost = walk(new Map(), true);
  assert.deepEqual([lost.shown.get('self'), lost.journal.get('ms_adulterer')], [false, 20], 'an empty memory: gone, and the quest stays');
  const [f, d] = repaired({ journal: { MS_Adulterer: 20 }, facts: { 'mournhold, godsreach': { 'c:7702:1': { t: 'disabled' } } } });
  assert.deepEqual([f, d.facts], [[1457], { 'mournhold, godsreach': { 'c:7702:1': { t: 'enabled' } } }]);
  const w = walk(memory(d, 'tarenscript'), true);
  assert.deepEqual([w.shown.get('self') ?? true, w.journal.get('ms_adulterer')], [true, 30]);
  healthy('the walk is under way or over', { journal: { ms_adulterer: 20 }, memberVars: { 'mournhold, godsreach': { 'c:7702:1': { doOnce: 1, enabled: 2, walkstate: 4 } } } });
  healthy('he shows himself at 10', { journal: { ms_adulterer: 10 } });
  healthy('dead', { journal: { ms_adulterer: 20 }, kills: { 'taren andoren': 1 } });
});

test('wired: a character who lost him logs in, and the page is told that he stands there and what he remembers', async (t) => {
  const PLACE = '30,30', KEY = 'c:30:1'; // the tables name Morrowind.esm 0, the session's list 1
  const analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: ['disable', 'enable'], onActivate: false, onDeath: true };
  const w = await groupWorld(t, { sharing: { scriptClasses: false } }, { [PLACE]: { 'c:30:0': { id: 'taren andoren', ops: ['disable', 'enable'], stages: ['ms_adulterer:10'] } } }, {
    'script-classes.json': { tarenscript: { run: 'client', why: ['reads-player'], attachedTo: ['taren andoren'], analysis: { ...analysis, actsFromZero: ['doonce', 'enabled', 'walkstate'] } } },
    'client-local-refs.json': { [PLACE]: { 'c:30:0': 'tarenscript' } } });
  const a = await w.join('Avis');
  const look = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Avis' } as unknown as NonNullable<PlayerDoc['appearance']>;
  w.server.playerStore.update(a.charId, (d) => { d.appearance ??= look; d.journal = { ms_adulterer: 20 }; d.facts = { [PLACE]: { [KEY]: { t: 'disabled' } } }; });
  a.c.close();
  await settle();
  const again = await TestClient.connect(w.server.port);
  t.after(() => again.close());
  await again.joinExisting('Avis');
  const view = (await again.waitEvent('PhaseView', (v) => (v as { full?: boolean }).full === true, 5000)).value as { members?: object };
  assert.deepEqual(view.members, { [PLACE]: { [KEY]: { doonce: 1, enabled: 1, walkstate: 0 } } });
  again.sendCellChange(PLACE, 30 * 8192 + 4096, 30 * 8192 + 4096, 0);
  const cell = (await again.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === PLACE)).value as { enabled: string[]; disabled: string[] };
  assert.deepEqual([Object.values(cell.enabled).includes(KEY), Object.values(cell.disabled).includes(KEY)], [true, false]);
});
