// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2101: THE SCROLL OF THE WOLF ENDER (BM_Lycanthropycure), FOR TWO WEREWOLVES. No other scenario plays this cure (s724 is
// the potion of the first three days, s1463 and s1465 the witches' rite).
// What it proves: A and B are werewolves in Gloomy Cave, B already promised to Hircine (BM_SkaalAttack 30). B reads the
//   scroll: "Not yet, My Hound", nothing changes. A takes the scroll out of the icicle, reads it and reloads the page at
//   once: A has the stage (20) AND the cure (PCWerewolf -1), on the engine and in the record. By night B turns into the
//   wolf, A beside B does not, and nobody has seen B change (PCKnownWerewolf 0).
// SEAMS (logged): the three days of the disease (PCWerewolf 1 and StartScript WereChangeScript, as WereCheckScript ends
//   them; s724 plays them), B's promise by the quest: hook, the way by PositionCell, B's scroll by give:.
// NOT PROVEN: that B sees no icicle (IcicleScript hides it from a hound; no page mirror shows a container).
// NEEDS: retail Bloodmoon.esm, the managed peer, TEST_HOOKS=1, engine and server with OT3-2284. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, SEYDA, scriptClassesEnv } from './_phase.mjs';
import { LONG, STEP, countOf, give, globalOf, hasExpr, reloadPage } from './_journey.mjs';
import { MARKS, globalByHook, jump, pair, reaches, runLine, seam, stageByHook, stageNow } from './_trib.mjs';
import { closeWindows } from './_dayone.mjs';
import { takeFrom } from './_daedric.mjs';
import { hourOf, isNight, noDeath, restTo, wereChange, wolfRow } from './_bm2.mjs';
import { noLuaErrors, skipWithoutBloodmoon, storedGlobal, storedStage, storedUntil } from './_solstheim.mjs';
import { SHOP_CELL } from './_vampclan.mjs';

export const managedPeer = true;
// The clock stands at the new world's 09:00 and a rest moves the sleeper's own: day until each chooses the night.
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\nrestSky = "personal"\n[time]\nscale = 0\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const QUEST = 'bm_lycanthropycure', STAGE = 20, SCROLL = 'sc_lycanthropycure', ICICLE = 'contain_bm_fakerock_2';
export const CAVE = 'Solstheim, Gloomy Cave', AT = { a: { x: 129, y: 1291, z: -173 }, b: { x: 40, y: 1240, z: -173 } };
export const HOUND = { quest: 'bm_skaalattack', stage: 30 };

async function read(ctx, c) {
  await ctx.sleep(2_000); // the scroll's script has seen its reader (PCSkipEquip)
  await c.cmd(`use:${SCROLL}`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { a, b } = await pair(ctx, 'wolfender', SHOP_CELL.name);
  assert.ok(!isNight(await hourOf(a)), `the world begins by day, not at ${await hourOf(a)}`);
  for (const c of [a, b]) {
    await globalByHook(ctx, c, 'PCWerewolf', 1, 'the three days of the disease are s724\'s');
    seam(ctx, c, 'StartScript WereChangeScript (WereCheckScript\'s last line)');
    await runLine(ctx, c, 'arrille', 'StartScript WereChangeScript');
  }
  await globalByHook(ctx, a, 'PCKnownWerewolf', 1, 'somebody saw A change');
  await stageByHook(ctx, b, HOUND.quest, HOUND.stage, 'the siege of the village is s723\'s');
  for (const [c, at] of [[a, AT.a], [b, AT.b]]) await jump(ctx, c, 'arrille', CAVE, at, 'the way to the cave is not played');

  // --- 1. the hound reads it.
  seam(ctx, b, `${SCROLL} by give: (the icicle hides from a hound)`);
  await give(ctx, b, SCROLL);
  await read(ctx, b);
  await b.waitFor('String(window.omw.state.uiMode||"") === "Scroll"', STEP, 'B: the scroll never opened');
  await ctx.sleep(4_000);
  assert.deepEqual([await stageNow(b, QUEST), await globalOf(b, 'PCWerewolf')], [null, 1], "Hircine's hound was cured by the scroll");
  await closeWindows(ctx, b);
  ctx.log('ok: B is still the hound');

  // --- 2. A takes it from the ice, reads it, and the page goes.
  await takeFrom(ctx, a, ICICLE, SCROLL);
  await read(ctx, a);
  await reaches(a, QUEST, STAGE, 'the Scroll of the Wolf Ender');
  await reloadPage(a);
  await reaches(a, QUEST, STAGE, 'the reload after the reading');
  await a.waitFor(hasExpr('globalVars', 'PCWerewolf', -1), STEP, 'A is cured by the journal and still a werewolf');
  assert.equal(await globalOf(a, 'PCKnownWerewolf') ?? 0, 0, 'A is cured and still known as a werewolf');
  assert.equal(await countOf(a, SCROLL), 1, 'the scroll is not in the pack after the reload');
  const da = await storedUntil(ctx, MARKS.a, (d) => storedStage(d, QUEST) === STAGE && storedGlobal(d, 'PCWerewolf') === -1);
  assert.deepEqual([storedStage(da, QUEST), storedGlobal(da, 'PCWerewolf')], [STAGE, -1], "A's record is not the cured one");
  assert.deepEqual([await stageNow(b, QUEST), await globalOf(b, 'PCWerewolf')], [null, 1], "A's cure reached B");
  ctx.log('ok: A is cured, after a reload too; B is not');

  // --- 3. the night.
  const [idA, idB] = [String(await a.eval('window.omw.state.playerId')), String(await b.eval('window.omw.state.playerId'))];
  for (const [c, id] of [[a, idB], [b, idA]]) await c.waitFor(`${wolfRow(id)}.x !== undefined`, LONG, `${c.name} draws the other`);
  await restTo(ctx, b, 22);
  await a.waitFor(`${wolfRow(idB)}.were === true`, 90_000, 'A never saw B turn into the wolf at night');
  await restTo(ctx, a, 22);
  assert.ok(isNight(await hourOf(a)), `A's own hour is ${await hourOf(a)}, not night: the check below would say nothing`);
  const wc = await wereChange(ctx, a);
  assert.equal(wc?.running, true, `A's WereChangeScript does not run after the reload, so the night proves nothing: ${JSON.stringify(wc)}`);
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(2_000)) assert.equal(await b.eval(`${wolfRow(idA)}.were === true`), false, 'the cured A turned into the wolf');
  assert.equal(await globalOf(b, 'PCKnownWerewolf') ?? 0, 0, "a friend's body counted as a witness of B's change");
  for (const c of [a, b]) noDeath(ctx, c.name, 'in the cave');
  noLuaErrors(a, b);
  ctx.log('PASS: the scroll cured the one who was free to be cured, a reload took nothing back, and the hound kept the wolf');
}
