// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2104: THE PAGE RELOADED IN THE MOMENT OF THE CHANGE. Findings 987 (OT3-2284) and 989 (OT3-2312). A page reloaded in the
// second after becoming a vampire came back a vampire without powers, or with the powers and up to 35 points less of each
// raised skill for good; one reloaded in the second after the cure was cured by the journal and a vampire for good.
// What it proves (one player): the clan's own script runs and the page is reloaded as soon as PCVampire reads 1: A has all six
//   abilities, and each number is the old one plus the clan's points, once. The cure's script runs with its stage and the
//   page is reloaded at PCVampire -1: no ability is left, each number is the old one, and the stage is there.
// SEAMS (logged): the bite, the three days and Molag Bal's statue are s728's; the two scripts are the game's own.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, engine and server with both. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, scriptClassesEnv } from './_phase.mjs';
import { STEP, globalOf, hasExpr, reloadPage } from './_journey.mjs';
import { MARK, MARKS, findings, reaches, seam } from './_trib.mjs';
import { noLuaErrors, storedGlobal, storedSpells, storedStage, storedUntil } from './_solstheim.mjs';
import { CLANS, SHOP_CELL } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const TURN = 'Vampire_Aundae_PC', CURE = 'Vampire_Cure_PC', QUEST = 'ms_vampirecure', CURED = 50;
export const ABILITIES = ['vampire attributes', 'vampire skills', 'vampire immunities', 'vampire sun damage', 'vampire touch', 'vampire aundae specials'];
/** What the six abilities add together. */
export const POINTS = {
  attributes: { strength: 20, willpower: 40, speed: 20 },
  skills: { sneak: 30, athletics: 30, acrobatics: 30, handtohand: 30, unarmored: 30, illusion: 30, mysticism: 50, destruction: 50, shortblade: 20 },
};

const numbersOf = (d) => Object.fromEntries(Object.entries(POINTS).flatMap(([map, of]) => Object.keys(of).map((id) => [id, Number(d?.stats?.[map]?.[id])])));
const plus = (n, times) => Object.fromEntries(Object.entries(n).map(([id, v]) => [id, v + times * (POINTS.attributes[id] ?? POINTS.skills[id])]));
const wrong = (got, want) => Object.keys(want).filter((id) => got[id] !== want[id]).map((id) => `${id} ${got[id]}, not ${want[id]}`);
const powers = (d) => ABILITIES.filter((s) => storedSpells(d).includes(s));

/** The record once it says what it should, or the last one after 40 s; and once more 10 s later. */
async function settled(ctx, ok) {
  await storedUntil(ctx, MARKS.a, ok, 40_000);
  await ctx.sleep(10_000);
  return storedUntil(ctx, MARKS.a, ok, 5_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const a = await ctx.launchClient('change-a', '', { ...BOOT, startCell: SHOP_CELL.name });
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled');
  await a.cmd(`gvar:${MARK}:${MARKS.a}`);
  await a.waitFor(hasExpr('globalVars', MARK, MARKS.a), STEP, 'A: marker global set');
  await ctx.sleep(10_000);
  const before = numbersOf(await storedUntil(ctx, MARKS.a, (d) => Object.values(numbersOf(d)).every(Number.isFinite), 60_000));
  assert.ok(Object.values(before).every(Number.isFinite), `the record has no full set of numbers: ${JSON.stringify(before)}`);

  // --- 1. into the clan.
  seam(ctx, a, `StartScript ${TURN} (the bite and the three days are s728's)`);
  await a.cmd(`mwscript:arrille:StartScript ${TURN}`);
  await a.waitFor(hasExpr('globalVars', 'pcvampire', 1), STEP, `PCVampire never became 1 (${TURN})`);
  await reloadPage(a);
  const vampire = plus(before, 1);
  let d = await settled(ctx, (x) => powers(x).length === ABILITIES.length && wrong(numbersOf(x), vampire).length === 0);
  assert.deepEqual([await globalOf(a, 'pcvampire'), await globalOf(a, 'vampclan'), storedGlobal(d, 'pcvampire')], [1, CLANS.aundae, 1], 'A is not a vampire of the clan after the reload');
  assert.deepEqual(powers(d), ABILITIES, 'a vampire without the powers');
  for (const w of wrong(numbersOf(d), vampire)) f.add(`the vampire's ${w}`);
  ctx.log('ok: a whole vampire after the reload');

  // --- 2. and out of it.
  seam(ctx, a, `${QUEST} ${CURED} and StartScript ${CURE}, together (Molag Bal's statue is s728's)`);
  await a.eval(`${JSON.stringify([`quest:${QUEST}:${CURED}`, `mwscript:arrille:StartScript ${CURE}`])}.forEach(function (t) { window.omw.send(t); }); 1`);
  await a.waitFor(hasExpr('globalVars', 'pcvampire', -1), STEP, `PCVampire never became -1 (${CURE})`);
  await reloadPage(a);
  await reaches(a, QUEST, CURED, 'the reload after the cure');
  d = await settled(ctx, (x) => powers(x).length === 0 && wrong(numbersOf(x), before).length === 0);
  assert.deepEqual([await globalOf(a, 'pcvampire'), storedGlobal(d, 'pcvampire'), storedStage(d, QUEST)], [-1, -1, CURED], 'A is not cured after the reload');
  assert.deepEqual(powers(d), [], 'cured by the journal, and still with the powers of a vampire');
  for (const w of wrong(numbersOf(d), before)) f.add(`the cured character's ${w}`);
  noLuaErrors(a);
  f.check('a reload in the moment of the change');
  ctx.log('PASS: a whole vampire and then a whole mortal, with a reload in the middle of each change');
}
