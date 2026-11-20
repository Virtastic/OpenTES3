// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-646: THE TRIBUNAL MAIN QUEST FOR TWO PLAYERS. Shared steps for s712-s719, one scenario per
// beat of Tribunal's main line. Library, not a scenario (leading underscore).
//
// Every beat has the same shape (the ticket's acceptance):
//   - A is on the quest: the stages BEFORE the beat come from the quest:/gvar: hooks, each one
//     logged as a SEAM so a reader of the run log sees what was not played;
//   - B stands beside A without the quest; the beat itself is played for real by A (the quest
//     bot's dialogue clicks, real blows through hitn:, the hand's activate:, the loot window);
//   - A reaches the next stage and the reward; B's journal, story globals, weather overrides and
//     view of the cell (actorProbe) do not move (snapshotOf / sameAs);
//   - B then plays the same beat to the same result; both relog and keep it; the server's stored
//     records agree (players.db, told apart by a marker story global as in s445).
// A product answer that is wrong in a way the rest of the run can still say something about is
// collected as a FINDING (findings()) and the scenario fails at the end with all of them, so one
// run names every seam it crossed instead of the first.
// WRITTEN WITHOUT A RUN (no harness in the authoring session).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, docByGlobal, hasExpr, mirror, pick, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';

export { converse } from './_contract.mjs';
export const TRIBUNAL = RETAIL && existsSync(join(ROOT, 'play', 'mwdata', 'Tribunal.esm'));
/** A story global no Tribunal beat reads: tells the stored records of A and B apart. */
export const MARK = 'FreedSlavesCounter';
export const MARKS = { a: 61, b: 62 };

/** The skip guard every s71x starts with. True when the scenario must stop. */
export function skipped(ctx) {
  if (!TRIBUNAL) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return true; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return true; }
  return false;
}

/** A and B booted in `startCell` (a ?start= cell), journals synced, each marked for players.db. */
export async function pair(ctx, tag, startCell) {
  const boot = { ...BOOT, startCell };
  const a = await ctx.launchClient(`${tag}-a`, '', boot);
  const b = await ctx.launchClient(`${tag}-b`, '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(startCell.toLowerCase())}`, 180_000,
      `${c.name} starts in "${startCell}" (cell is "${await c.eval('window.omw.state.cell||""')}")`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
  }
  return { a, b, boot };
}

export const seam = (ctx, c, what) => ctx.log(`SEAM (${c.name}): ${what}`);

/** A stage the run does not play: the quest: hook, logged. */
export async function stageByHook(ctx, c, quest, stage, why) {
  seam(ctx, c, `${quest} ${stage} by the quest: hook (${why})`);
  await c.cmd(`quest:${quest}:${stage}`);
  await c.waitFor(stageExpr(quest, stage), STEP, `${c.name}'s engine journal never read ${quest} ${stage} (quest: hook)`);
}
/** A story global the run does not play: the gvar: hook, logged. */
export async function globalByHook(ctx, c, name, value, why) {
  seam(ctx, c, `${name} = ${value} by the gvar: hook (${why})`);
  await c.cmd(`gvar:${name}:${value}`);
  await c.waitFor(hasExpr('globalVars', name, value), STEP, `${c.name}: ${name} never read ${value} (gvar: hook)`);
}

/** Waits for the engine journal to read `quest` at `stage`; the message names what it reads. */
export async function reaches(c, quest, stage, what, timeoutMs = STEP) {
  await c.waitFor(stageExpr(quest, stage), timeoutMs, `${c.name}: ${what} did not write ${quest} ${stage}`)
    .catch(async (e) => { throw new Error(`${e.message} (engine journal: ${JSON.stringify(await stageOf(c, quest))})`); });
}

/** mwscript:<rec>:<line> on `c`, waiting for the hook's own answer (s628's runHook): a hook that
 *  found no ref of `rec` near the player is retried, one built without test hooks fails. */
export async function runLine(ctx, c, rec, line, budgetMs = 4 * STEP) {
  const said = () => c.logMatches(/\[mp\] (mpTestRunScript|nearestContentRef)/);
  const until = Date.now() + budgetMs;
  let last = '';
  while (Date.now() < until) {
    const n0 = said().length;
    await c.cmd(`mwscript:${rec}:${line}`);
    let ran, missed;
    while (Date.now() < until && !ran && !missed) {
      await ctx.sleep(500);
      const fresh = said().slice(n0);
      if (fresh.length) last = fresh.join(' | ');
      assert.ok(!fresh.some((l) => /engine built without OMW_TEST_HOOKS/.test(l)), 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
      ran = fresh.find((l) => /mpTestRunScript: \S+.* id=/.test(l));
      missed = fresh.some((l) => /mpTestRunScript: no ref of/.test(l));
    }
    if (ran) return ran;
    if (missed) await ctx.sleep(2_000);
  }
  throw new Error(`${c.name}: mwscript:${rec}:${line} never ran (console: ${last || 'no answer from the hook'})`);
}

/** Into another cell the way a quest script moves the player (MHTransportScript, SothaSilTeleport):
 *  `Player->PositionCell` run on the nearest ref of `via` (a record standing in the CURRENT cell).
 *  Logged as a seam: the walk through the sewers is not played. */
export async function jump(ctx, c, via, cell, at, why) {
  seam(ctx, c, `into "${cell}" by PositionCell on ${via} (${why})`);
  await runLine(ctx, c, via, `Player->PositionCell ${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.z)} 0 ${JSON.stringify(cell)}`);
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, 60_000,
    `${c.name} never arrived in "${cell}" (cell is "${await c.eval('window.omw.state.cell||""')}")`);
  await ctx.sleep(3_000);
}

/** The engine's own view of one character's part of the story: journal stage, the named story
 *  globals, the weather overrides it applied, and the named actors as it draws them. */
export async function snapshotOf(c, { quests = [], globals = [], actors = [] } = {}) {
  const [j, g, probe, off] = [await mirror(c, 'journalEngine'), await mirror(c, 'globalVars'), await mirror(c, 'actorProbe'), await mirror(c, 'actorProbeOff')];
  const view = (r) => (probe[r] ? (probe[r].dead ? 'dead' : 'standing') : (off[r] ? 'disabled' : 'absent'));
  return {
    journal: Object.fromEntries(quests.map((q) => [q, pick(j, q) ?? null])),
    globals: Object.fromEntries(globals.map((n) => [n, pick(g, n) ?? null])),
    weather: String(await c.eval('window.omw.state.weatherOverrides||""')),
    actors: Object.fromEntries(actors.map((r) => [r, view(r)])),
  };
}
/** Field by field, so a failure names what moved (never one big deepEqual).
 *  OT3-855: `absentAs` { record: state } reads an actor 'absent' in `before` as its default
 *  state (e.g. 'disabled' for a ref Startup disables): a snapshot taken before the probe saw a
 *  freshly entered cell then settling into that default is no move. Any other change (toward
 *  'standing' or 'dead') still is. */
export function sameAs(before, after, who, what, { absentAs = {} } = {}) {
  const moved = [];
  for (const k of ['journal', 'globals', 'actors']) {
    for (const [n, v0] of Object.entries(before[k])) {
      const v = k === 'actors' && v0 === 'absent' && absentAs[n] ? absentAs[n] : v0;
      if (after[k][n] !== v) moved.push(`${k}.${n}: ${JSON.stringify(v0)} -> ${JSON.stringify(after[k][n])}`);
    }
  }
  if (before.weather !== after.weather) moved.push(`weatherOverrides: "${before.weather}" -> "${after.weather}"`);
  return moved.length ? `${who}'s world moved when ${what}: ${moved.join('; ')}` : null;
}

/** The server's stored record of the character marked `m` (players.db). */
export async function stored(ctx, m) {
  const d = await docByGlobal(ctx, MARK, m);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${m} was not found`);
  return d;
}
export const storedStage = (d, quest) => pick(d?.journal ?? {}, quest);
export const storedGlobal = (d, name) => pick(d?.globals ?? {}, name);
export const storedHas = (d, item) => (d?.inventory ?? []).some((i) => String(i.id ?? i.refId ?? i.recordId ?? '').toLowerCase() === item.toLowerCase());

/** Collects product findings; check() fails the scenario with all of them at the end. */
export function findings(ctx) {
  const list = [];
  return {
    add: (msg) => { if (msg) { list.push(msg); ctx.log(`FINDING: ${msg}`); } },
    check: (what) => assert.equal(list.length, 0, `${what}: ${list.length} finding(s):\n  - ${list.join('\n  - ')}`),
  };
}

/** Both log out and in with fresh browsers (s203's relog); returns the new handles. */
export async function relogBoth(ctx, a, b, tag, boot) {
  const a2 = await relogFresh(ctx, a, `${tag}-a`, boot);
  const b2 = await relogFresh(ctx, b, `${tag}-b`, boot);
  return [a2, b2];
}

/** The live journal stage, or null. */
export const stageNow = async (c, quest) => (await stageOf(c, quest)) ?? null;
/** True once the dialogue window is up on `c` (a forced greeting). */
export const inDialogue = async (c) => String(await c.eval('window.omw.state.uiMode||""')) === 'Dialogue';
/** True when the engine journal reads `quest` at `stage` within `ms` (no throw: for findings). */
export const stageWithin = (c, quest, stage, ms) => c.waitFor(stageExpr(quest, stage), ms, 'stage').then(() => true, () => false);
/** A static placed in each cell the beats move between (Tribunal.esm), for jump()'s `via`: the
 *  hook needs an ENABLED content ref near the player, and a quest NPC may be disabled or dead. */
export const ANCHOR = {
  'mournhold temple: high chapel': 'in_mh_temple_01',
  'old mournhold: abandoned crypt': 'in_m_sewer_hall_01',
  'mournhold temple: reception area': 'in_mh_temple_02',
  'mournhold temple: office of the lord archcanon': 'in_mh_int_center_01',
  'sotha sil, dome of sotha sil': 'in_sotha_pillars01',
  'mournhold, royal palace throne room': 'in_mh_throne_room_01',
  'bamz-amschend, skybreak gallery': 'in_dwe_weathmach00_exp',
  'mournhold, great bazaar': 'furn_planter_mh_02',
};
/** jump() from wherever `c` stands, through that cell's ANCHOR. */
export async function jumpFrom(ctx, c, cell, at, why) {
  const here = String(await c.eval('window.omw.state.cell||""')).toLowerCase();
  const via = ANCHOR[here];
  assert.ok(via, `${c.name}: no anchor record known for "${here}" (_trib.mjs ANCHOR)`);
  await jump(ctx, c, via, cell, at, why);
}
