// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1555: MS_JOBHUNT'S APPRENTICES MOVE FOR THE TALKER ONLY, AND STAY MOVED ACROSS A RELOG
// (OT3-1063 findings 116 OT3-1579, 117 OT3-1580). Read from Tribunal.esm (pinned by
// server/test/s1555plan.test.ts):
//   Ilnori Faustus (Mournhold, Craftsmen's Hall), "become an adventurer" INFO 10847146571599122168:
//     Journal MS_JobHunt 1, StartScript IlnoriCellCheck. IlnoriCellCheck, on the next CellChanged,
//     sets ilnori_faustus.change to 1; IlnoriScript Disables Ilnori once his change reads 1.
//   Therdon (Mournhold, The Winged Guar), "drink away" 1924184011407624986 -> choice 1
//     11446266333137416728 -> choice 2 2545215469614928165: Journal MS_JobHunt 20, StartScript
//     TherdonCellCheck, which on the next CellChanged sets therdon.change to 1. TherdonScript
//     Disables Therdon on his own change; Therdon2Script (Therdon2, in the Craftsmen's Hall) Enables
//     Therdon2 while therdon.change == 1, else Disables him.
//   Before 116 IlnoriScript / TherdonScript ran on the sim peer: one character's chat sent the two
//   away for every friend. Before 117 Therdon2Script ran there too (Therdon2 in the smithy for all),
//   and with the class change alone a relog lost therdon.change (filed under the tavern), so the
//   talker entering the smithy first had Therdon2 hidden again.
// Asserted (A talks, B stands beside A the whole time and never talks; no party):
//   1. In the Craftsmen's Hall both see Ilnori standing and Therdon2 disabled.
//   2. A asks Ilnori "become an adventurer" (MS_JobHunt 1); both move to The Winged Guar (A's
//      IlnoriCellCheck fires). Both see Therdon. A plays Therdon's "drink away" to its end
//      (MS_JobHunt 20). B's journal holds no MS_JobHunt.
//   3. Both move back to the Craftsmen's Hall (A's TherdonCellCheck fires): A sees Ilnori disabled
//      and Therdon2 standing; B sees Ilnori standing and Therdon2 disabled (findings 116, 117).
//   4. Both move to The Winged Guar: A sees Therdon disabled, B sees him standing (finding 116).
//   5. Both back in the smithy; A relogs there (the login restore of therdon.change from the
//      tavern, finding 117): A still sees Therdon2 standing and Ilnori disabled; B unchanged.
//   6. No Lua error on either client.
// THE SEAMS (logged): the walks between the two buildings are PositionCell lines run with the
// mwscript: hook on a static of the current cell.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold, Craftsmen's Hall" is a valid ?start= cell;
// the PositionCell spots (0 1280 -100 in the hall, -470 690 -340 in the tavern) stand on a floor;
// the dialogue-started CellCheck scripts see CellChanged on the PositionCell move; the peer holds
// both interiors (anchors) so Therdon and Ilnori are puppets on both screens.
// RETAIL DATA (Tribunal) + managed peer + the scanner's tables with [sharing] scriptClasses +
// TEST_HOOKS (mwscript:, gvar:, topic:). Needs the engine rebake and peer rebuild with findings
// 116-117 (fe5216d1c, 16c838ff3). Unrun at commit time (node --check and s1555plan.test.ts only).
import assert from 'node:assert/strict';
import { relogFresh } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, disabledExpr, scriptClassesEnv, standingExpr, waitClasses } from './_phase.mjs';
import { converse, findings, jump, pair, reaches, skipped, stageNow } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

const QUEST = 'ms_jobhunt';
export const HALL = { name: "Mournhold, Craftsmen's Hall", via: 'in_mh_int_center_01', at: { x: 0, y: 1280, z: -100 } };
export const GUAR = { name: 'Mournhold, The Winged Guar', via: 'furn_de_bar_01', at: { x: -470, y: 690, z: -340 } };
export const INFO = { ilnori: '10847146571599122168', drink: '1924184011407624986', drink1: '11446266333137416728', drink2: '2545215469614928165' };
const ILNORI = 'ilnori_faustus', THERDON = 'therdon', THERDON2 = 'therdon2';
const SEEN_MS = 90_000;

const sees = (c, rec, what) => c.waitFor(standingExpr(rec), SEEN_MS, `${c.name} sees ${rec} standing (${what})`);
const hidden = (c, rec, what) => c.waitFor(disabledExpr(rec), SEEN_MS, `${c.name} sees ${rec} disabled (${what})`);
/** Holds for `ms`: `rec` stays as `c` drew it (no late toggle from a friend's fact). */
async function stays(ctx, f, c, rec, standing, what, ms = 10_000) {
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    if (!(await c.eval(standing ? standingExpr(rec) : disabledExpr(rec)))) {
      f.add(`${c.name}: ${rec} turned ${standing ? 'away' : 'up'} (${what})`);
      return;
    }
  }
}
const toCell = async (ctx, c, cell, from) => jump(ctx, c, from.via, cell.name, cell.at, `the walk to ${cell.name} is not played`);

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'jh', HALL.name);
  for (const c of [a, b]) await waitClasses(c);

  // --- 1. the hall, before anyone talks.
  for (const c of [a, b]) {
    await sees(c, ILNORI, 'the hall at the start');
    await hidden(c, THERDON2, 'the hall at the start: Therdon is still in the tavern');
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already holds ${QUEST}`);
  }
  ctx.log('ok: both see Ilnori in the hall and no Therdon2');

  // --- 2. A sends Ilnori off and Therdon to the smithy.
  await converse(ctx, a, ILNORI, [{ topic: 'become an adventurer', expectInfo: INFO.ilnori }]);
  await reaches(a, QUEST, 1, `Ilnori's "become an adventurer" (INFO ${INFO.ilnori})`);
  for (const c of [a, b]) await toCell(ctx, c, GUAR, HALL);
  for (const c of [a, b]) await sees(c, THERDON, 'the tavern, before the chat');
  await converse(ctx, a, THERDON, [
    { topic: 'drink away', expectInfo: INFO.drink },
    { choice: 1, expectInfo: INFO.drink1 },
    { choice: 2, expectInfo: INFO.drink2 },
  ]);
  await reaches(a, QUEST, 20, `Therdon's "drink away" (INFO ${INFO.drink2})`);
  const bStage = await stageNow(b, QUEST);
  if (bStage !== null) f.add(`B holds ${QUEST} ${bStage} without a word to anyone`);
  ctx.log('ok: A holds MS_JobHunt 20 by real dialogue');

  // --- 3. back in the hall: moved for A only.
  for (const c of [a, b]) await toCell(ctx, c, HALL, GUAR);
  await hidden(a, ILNORI, "A's IlnoriCellCheck set his change: he left for A").catch((e) => f.add(e.message.split('\n')[0]));
  await sees(a, THERDON2, "A's TherdonCellCheck set therdon.change: Therdon2 works the forge for A").catch((e) => f.add(e.message.split('\n')[0]));
  await sees(b, ILNORI, 'B never talked: Ilnori stays for B (finding 116)').catch((e) => f.add(e.message.split('\n')[0]));
  await hidden(b, THERDON2, 'B never talked: no Therdon2 for B (finding 117)').catch((e) => f.add(e.message.split('\n')[0]));
  await stays(ctx, f, b, ILNORI, true, 'B in the hall after A sent him off (finding 116)');
  await stays(ctx, f, b, THERDON2, false, 'B in the hall after A sent Therdon (finding 117)', 2_000);
  ctx.log('checked: the hall for A and B');

  // --- 4. the tavern: Therdon gone for A only.
  for (const c of [a, b]) await toCell(ctx, c, GUAR, HALL);
  await hidden(a, THERDON, "A's own therdon.change").catch((e) => f.add(e.message.split('\n')[0]));
  await sees(b, THERDON, 'B never talked: Therdon stays for B (finding 116)').catch((e) => f.add(e.message.split('\n')[0]));
  await stays(ctx, f, b, THERDON, true, 'B in the tavern after A sent him off (finding 116)');
  ctx.log('checked: the tavern for A and B');

  // --- 5. A relogs in the hall: therdon.change comes back with the login (finding 117).
  for (const c of [a, b]) await toCell(ctx, c, HALL, GUAR);
  await ctx.sleep(5_000); // A's pose in the hall is the logged-out spot
  a = await relogFresh(ctx, a, 'jh-a', boot);
  await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'A: journal synced after the relog');
  await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(HALL.name.toLowerCase())}`, 120_000, 'A is back in the hall after the relog');
  await waitClasses(a);
  await reaches(a, QUEST, 20, 'the relog');
  await sees(a, THERDON2, 'after the relog, first in the hall: therdon.change restored at login (finding 117)').catch((e) => f.add(e.message.split('\n')[0]));
  await stays(ctx, f, a, THERDON2, true, 'A after the relog (finding 117)');
  await hidden(a, ILNORI, 'after the relog').catch((e) => f.add(e.message.split('\n')[0]));
  await stays(ctx, f, b, ILNORI, true, "B while A relogged", 2_000);
  await stays(ctx, f, b, THERDON2, false, "B while A relogged", 2_000);
  ctx.log('checked: A relogged in the hall');

  // --- 6. no Lua error.
  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1555 MS_JobHunt per character');
  ctx.log('PASS: Ilnori, Therdon and Therdon2 moved for the talker only, and stayed moved across a relog');
}
