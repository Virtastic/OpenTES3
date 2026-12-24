// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2599: KILLED BY GUALTIERUS SPURIUS, AND BACK AGAIN ("Smugglers", Bloodmoon, 90). He is calm only while Saenus Lusius, who follows
// the character, is near him, and his script says so once. A character who dies there stands up in Fort Frostmoth. Saenus has to be in the
// caverns when they come back, soon or late, and has to follow them; Spurius has to be there, hostile, and calmed by the script then.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { ESCORT_GRACE_MS } from '../src/phase/escort';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CAVES, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';

const FORT = 'fort frostmoth, general quarters', SAENUS = 'c:50:1', SPURIUS = 18044;
const TABLES = { 'script-classes.json': { spuriousscript: { run: 'client', why: ['reads-player', 'story-global'], attachedTo: ['gualtierus spurius'],
  analysis: { globalsRead: ['luciuschosen', 'smugdead'], readsPlayer: ['journal'], journalRead: ['bm_smugglers'] } } } };
const REFS = { [FORT]: { 'c:50:0': { id: 'saenus lusius', ops: ['aifollow'], stages: ['bm_smugglers:10', 'bm_smugglers:30'] } }, [CAVES]: { [`c:${SPURIUS}:0`]: { id: 'gualtierus spurius' } } };
const follows = (w: GroupWorld, f: Friend, cell: string) => w.server.world.variants.inCell(cell).find((v) => v.refKey === SAENUS && v.state === 'live' && v.phase === w.server.world.avatarPhaseKey(f.me, cell))?.follow;
const holds = async (w: GroupWorld, cell: string): Promise<void> => { w.peer.sendCellChange(cell, 0, 0, 0); await until(() => w.server.world.holderOf(cell) !== undefined, `the simulator holds ${cell}`); };

/** The character walks into the caverns with Saenus, is struck dead by Spurius, and is stood up elsewhere. */
async function struckDown(t: TestContext): Promise<{ w: GroupWorld; a: Friend }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: true }, rules: { respawnDelaySeconds: 0 } }, REFS, TABLES), a = await w.join('Avis');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['bm_smugglers'] = 80; }, 'soon');
  w.peer.sendEvent('ActorDisposition', { ref: contentRef(SPURIUS), cellKey: CAVES, epoch: w.epoch, ai: { fight: 100, flee: 30, alarm: 0 } });
  await until(() => eventsOf(a.c, 'ActorDisposition').length > 0, 'Spurius is hostile');
  await holds(w, FORT);
  await w.walk(a, FORT);
  assert.equal(w.server.world.onEscortOrder?.(a.me, FORT, FORT, SAENUS), 'forked');
  await until(() => follows(w, a, FORT) === a.id, 'Saenus follows');
  const phase = w.server.world.avatarPhaseKey(a.me, FORT);
  await holds(w, CAVES);
  await w.walk(a, CAVES);
  w.peer.sendEvent('ActorCellChange', { cellKey: FORT, epoch: w.server.world['authority'].currentEpoch(FORT), ref: contentRef(50), vphase: phase, toCellKey: CAVES, x: 4000, y: 4000, z: 0, rotZ: 0 });
  await until(() => follows(w, a, CAVES) === a.id, 'into the caverns with them');
  w.peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.id, hp: { c: 0, b: 35 }, mp: { c: 10, b: 10 }, ft: { c: 10, b: 10 } }] });
  a.c.sendEvent('PlayerDeath', { n: 1 });
  await a.c.waitEvent('PlayerResurrect');
  await w.walk(a, FORT);
  await settle(300);
  assert.equal(w.server.playerStore.getCached(a.charId)?.journal?.['bm_smugglers'], 80, 'the quest stands where it stood');
  return { w, a };
}
/** Spurius's own script on their page, once Saenus is within 512 of him: StopCombat Player, SetFight 30. */
async function calmedNow(w: GroupWorld, a: Friend): Promise<void> {
  for (const [kind, args] of [['combat', { on: false, target: 'player' }], ['aisetting', { op: 'set', setting: 'fight', value: 30 }]] as [string, Body][]) {
    a.c.sendEvent('ScriptEffect', { ref: contentRef(SPURIUS), cellKey: CAVES, kind, args: { ...args, order: true }, script: 'spuriousScript' });
  }
  await until(() => w.server.playerStore.getCached(a.charId)?.calms?.['gualtierus spurius'] === 30, 'calm toward them');
}

test('OT3-2599: killed beside Gualtierus Spurius and back at once: Saenus is in the caverns and follows, and Spurius can be calmed', async (t) => {
  const { w, a } = await struckDown(t);
  await w.walk(a, CAVES);
  await until(() => follows(w, a, CAVES) === a.id, 'he follows them again');
  await calmedNow(w, a);
});

test('OT3-2599: killed beside Gualtierus Spurius and back after the walk was given up: Saenus waits in the caverns and follows again', async (t) => {
  const { w, a } = await struckDown(t);
  await settle(2_500); // the grace counts from the first 2 s sweep that finds nobody beside him
  const real = Date.now;
  Date.now = () => real() + ESCORT_GRACE_MS + 30_000;
  t.after(() => { Date.now = real; });
  await until(() => w.server.world.variants.inCell(CAVES).every((v) => v.refKey !== SAENUS || v.follow === undefined), 'the walk was given up', 20_000);
  const f = w.server.playerStore.getCached(a.charId)?.facts?.[FORT]?.[SAENUS];
  assert.equal(f?.t === 'moved' && f.cell, CAVES, 'he stands where they left him');
  await w.walk(a, CAVES);
  await until(() => follows(w, a, CAVES) === a.id, 'he follows them again', 20_000);
  await calmedNow(w, a);
});
