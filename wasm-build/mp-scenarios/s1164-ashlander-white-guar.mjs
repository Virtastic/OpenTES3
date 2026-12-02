// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1164: THE AHEMMUSA SIDE LINE "THE WHITE GUAR" (MS_WhiteGuar) FOR TWO PLAYERS. Ticket OT3-1030 (the
// full-game map: "the Ahemmusa, Zainab and Erabenimsun side lines for two players": none). The
// Ashlander quest where one unique creature and one unique NPC are switched on and off by ONE
// character's journal: guar_white_unique and Ashamanu Enable themselves at MS_WhiteGuar >= 20 and
// Disable themselves at >= 70 (their own scripts, and Urshamusa's hand-in line Disables both by
// name); the guar's script sends an AiEscort to "Player" and writes 50 when a player comes within
// 512; Ashamanu's writes 60 (with the guar beside) or 65 (without) when a player comes within 256.
// Ashamanu carries the quest's proof, the unique amulet, and has no dialogue: she is killed for it.
// The ids, read from Morrowind.esm (pinned by server/test/s1164plan.test.ts):
//   take:  Urshamusa Rapli (Ahemmusa Camp, exterior 11,16): her greeting = INFO 17319275232356422810
//          (journal < 10): 10; "dreams and visions" (< 20) = 6104246921143712024: 20 and the menu;
//          choice 1 = 30679170362445611569: 30 and the topic "white guar".
//   guar:  guar_white_unique (exterior 9,15), whiteguarScript: within 512 below 60: AiEscort, 50.
//   her:   Ashamanu (exterior 8,15), ashamanuScript: within 256 at <= 50: 60/65. A CORPSE BY HER
//          RECORD (NPDT health 0; journal 60/65: "I found the corpse of a woman"): she loads dead
//          on every engine and "amulet of ashamanu (unique)" is looted from her body (OT3-1464:
//          the scenario killed her and asked her to stand; the peer took her first sight for A's
//          kill and stood her up alive at 0 HP for B).
//   hand:  "white guar" at 65 = 3188417923451722673, at 60 = 2840286572377417556 (holding the
//          amulet): both "Ashamanu"->Disable, "Guar_White_UNIQUE"->Disable, 70. "amulet of ashamanu"
//          = 145351405091549046: 80, the amulet taken, "shield of the undaunted" given.
// Steps:
//   1. both are placed at the camp (snapto: SEAM, the journey north is not played) and take the
//      quest from Urshamusa (30).
//   2. A goes to the guar (snapto: SEAM): 50. The escort's walk is not played: A is placed beside
//      Ashamanu (SEAM): 60/65. A kills her and holds the amulet. B, at the camp, does not move.
//   3. A hands in: 70 (the guar and Ashamanu Disabled by the line) and 80, the shield.
//   4. B goes to the guar: it must still be there for B (FINDING otherwise: A's 70 removed the
//      guar from B's world) and it writes B's 50; B beside Ashamanu: her corpse must lie there for B
//      (FINDING otherwise: A's loot took her and the amulet from B); B loots its own: 70, 80.
//   5. both relog with fresh browsers: 80 and the shield for each, engine and stored record.
// THE HOOKS: snapto: (the walks), loot: (the body's window take), give: (the amulet when the loot did
// not come: a FINDING and a SEAM), bot: (dialogue). The guar, Ashamanu and Urshamusa are the game's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a far snapto from Seyda Neen reaches the Ashlander camp
// (s430 snaps as far); the guar's and Ashamanu's local scripts run on the near player's engine (or
// the peer credits that player's journal); a character outlasts Ashamanu (Fight 30: she fights back).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, deadExpr, standingExpr } from './_phase.mjs';
import { STEP, countOf, give, hasExpr } from './_journey.mjs';
import { takeFrom } from './_daedric.mjs';
import { snapTo } from './_dayone.mjs';
import { MARK, MARKS, converse, findings, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const QUEST = 'ms_whiteguar';
export const URSHAMUSA = 'urshamusa rapli';
export const GUAR = 'guar_white_unique';
export const ASHAMANU = 'ashamanu';
export const AMULET = 'amulet of ashamanu (unique)';
export const SHIELD = 'shield of the undaunted';
export const INFO = {
  greet: '17319275232356422810', dreams: '6104246921143712024', accept: '30679170362445611569',
  guar65: '3188417923451722673', guar60: '2840286572377417556', amulet: '145351405091549046',
};
// Each spot stands a little off the placed ref (read from Morrowind.esm), in the ref's own cell.
export const SPOTS = {
  camp: { x: 94368 + 160, y: 134363, z: 843 + 20, cell: '11,16' },   // Urshamusa Rapli
  guar: { x: 79107 + 300, y: 126069, z: 865 + 20, cell: '9,15' },    // guar_white_unique: within its 512
  her: { x: 70824 + 150, y: 126274, z: 864 + 20, cell: '8,15' },     // Ashamanu: within her 256
};
const WATCH = { quests: [QUEST], globals: [], actors: [] };

async function walkTo(ctx, c, key, why) {
  const s = SPOTS[key];
  seam(ctx, c, `${why} is not played: snapto ${s.x},${s.y},${s.z} (${s.cell})`);
  await snapTo(ctx, c, s, { cell: s.cell, what: key, timeoutMs: 120_000 });
}

async function take(ctx, c, side) {
  await walkTo(ctx, c, 'camp', 'the journey to the Ahemmusa camp');
  await c.waitFor(standingExpr(URSHAMUSA), 180_000, `${c.name} sees ${URSHAMUSA}`);
  await converse(ctx, c, URSHAMUSA, [{ topic: 'dreams and visions', expectInfo: INFO.dreams }, { choice: 1, expectInfo: INFO.accept }], { side });
  await reaches(c, QUEST, 30, `Urshamusa's "dreams and visions", choice 1 (INFO ${INFO.accept})`);
}

/** The guar, Ashamanu, the amulet; findings for what another character took. */
async function quest(ctx, c, f, other) {
  await walkTo(ctx, c, 'guar', 'the walk to the white guar');
  const guar = await c.waitFor(standingExpr(GUAR), 60_000, 'guar').then(() => true, () => false);
  if (!guar) f.add(`${GUAR} is not standing on ${c.name}'s screen at ${QUEST} 30${other ? ` after ${other} finished the quest (its 70 Disabled the guar)` : ''}`);
  const fifty = await c.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="${QUEST}")return j[k]>=50;return false;})()`, 30_000, '50').then(() => true, () => false);
  if (!fifty) f.add(`${c.name} stood beside the white guar and its script wrote no ${QUEST} 50 (journal ${await stageNow(c, QUEST)})`);
  await walkTo(ctx, c, 'her', "the guar's escort to Ashamanu");
  // OT3-1464: her record's health is 0: a corpse on every engine, never a standing actor.
  const her = await c.waitFor(deadExpr(ASHAMANU), 60_000, 'her corpse').then(() => true, () => false);
  if (!her) f.add(`${ASHAMANU}'s corpse is not on ${c.name}'s screen${other ? ` after ${other} looted theirs` : ''}${(await c.eval(standingExpr(ASHAMANU))) ? ' (she STANDS: a born corpse stood up)' : ''}`);
  const near = await c.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="${QUEST}")return j[k]===60||j[k]===65;return false;})()`, 30_000, '60').then(() => true, () => false);
  if (!near) {
    f.add(`${c.name} stood beside Ashamanu and her script wrote neither 60 nor 65 (journal ${await stageNow(c, QUEST)})`);
    seam(ctx, c, `${QUEST} 65 by the quest: hook, so the hand-in can still be judged`);
    await c.cmd(`quest:${QUEST}:65`);
    await reaches(c, QUEST, 65, 'the quest: hook');
  }
  if (her) {
    const how = await takeFrom(ctx, c, ASHAMANU, AMULET).catch((e) => { f.add(`${c.name} could not loot ${AMULET} from ${ASHAMANU}'s corpse: ${e.message}`); return null; });
    if (how) ctx.log(`ok: ${c.name} took ${AMULET} from ${ASHAMANU}'s corpse (${how})`);
  }
  if ((await countOf(c, AMULET)) < 1) {
    f.add(`${c.name} holds no ${AMULET} after Ashamanu (her quest loot did not reach the pack)`);
    seam(ctx, c, `${AMULET} given with give: so the hand-in can still be judged`);
    await give(ctx, c, AMULET, 1);
  }
  await walkTo(ctx, c, 'camp', 'the walk back to the camp');
  await c.waitFor(standingExpr(URSHAMUSA), 120_000, `${c.name} sees ${URSHAMUSA} again`);
  const st = await stageNow(c, QUEST);
  await converse(ctx, c, URSHAMUSA, [{ topic: 'white guar', expectInfo: st === 60 ? INFO.guar60 : INFO.guar65 }]);
  await reaches(c, QUEST, 70, `Urshamusa's "white guar" (${st})`);
  await converse(ctx, c, URSHAMUSA, [{ topic: 'amulet of ashamanu', expectInfo: INFO.amulet }]);
  await reaches(c, QUEST, 80, `Urshamusa's "amulet of ashamanu" (INFO ${INFO.amulet})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, AMULET), 0, `${c.name}: Urshamusa did not take the amulet`);
  assert.ok((await countOf(c, SHIELD)) >= 1, `${c.name}: the reward ${SHIELD} did not arrive`);
  ctx.log(`ok: ${c.name} finished ${QUEST} (80) and holds ${SHIELD}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('11,16')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const boot = BOOT;
  let a = await ctx.launchClient('wg-a', '', boot);
  let b = await ctx.launchClient('wg-b', '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} is settled`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
  }

  // --- 1. both take it.
  await take(ctx, a, 0);
  await take(ctx, b, Math.PI);
  ctx.log('ok: both took MS_WhiteGuar (30)');

  // --- 2.-3. A's whole quest; B waits at the camp.
  const b0 = await snapshotOf(b, WATCH);
  await quest(ctx, a, f, null);
  await ctx.sleep(4_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A followed the white guar and finished the quest'));
  for (const item of [AMULET, SHIELD]) if ((await countOf(b, item)) !== 0) f.add(`B holds ${item} after A's quest`);

  // --- 4. B's own.
  await quest(ctx, b, f, 'A');
  if ((await stageNow(a, QUEST)) !== 80) f.add(`B's quest moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'wg', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [c, d] of [[a, da], [b, db]]) {
    assert.equal(await stageNow(c, QUEST), 80, `${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}`);
    assert.equal(storedStage(d, QUEST), 80, `the server's record of ${c.name} holds ${QUEST} at ${storedStage(d, QUEST)}`);
    if (!storedHas(d, SHIELD)) f.add(`the server's record of ${c.name} holds no ${SHIELD}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the White Guar for two players');
  ctx.log("PASS: two players each followed their own white guar, killed their own Ashamanu and were rewarded by Urshamusa; neither's journal enabled or disabled the guar for the other; the records and a relog kept both");
}
