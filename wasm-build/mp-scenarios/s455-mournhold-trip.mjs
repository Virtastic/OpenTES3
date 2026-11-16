// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s455: THE MOURNHOLD TRIP, TWO PLAYERS. Ticket OT3-439 ("Mournhold trip (Tribunal teleport)").
// Tribunal's way to Mournhold is not a strider: Asciene Rane in Ebonheart's Grand Council
// Chambers answers the topic "transport to Mournhold", and her result runs MHTransportScript,
// which does Player->PositionCell into "Mournhold, Royal Palace: Reception Area" (read from
// Tribunal.esm). The jump leaves the Vvardenfell world for a cell of another content file, so
// it exercises the cell-change sync, the second expansion's refs and the per-character journal
// (the INFO writes TR_DBAttack 60) in one go. Nothing covered it.
//
// What it proves:
//   1. A and B start in the Grand Council Chambers and both talk to Asciene AT ONCE.
//   2. Each asks "transport to mournhold", answers the choice menu (1: "I fear I've been
//      marked by the Dark Brotherhood") and clicks Goodbye: the real dialogue handlers, no stage
//      is set by a hook. The answer's result is Journal TR_DBAttack 60 / StartScript
//      MHTransportScript / Goodbye, and the script waits for MenuMode 0 (the window closed).
//   3. Each arrives in the Royal Palace Reception Area (cell name) and its journal reads
//      TR_DBAttack 60 -- on its OWN journal (the other's trip does not write it early).
//   4. Both are in the same new cell: B's puppet of A is drawn within 1500 u of B, and both
//      are still there 10 s later (the server did not pull the jump back as a teleport).
//   5. No Lua error, no server rubber-band/kick line for either.
// THE HOOK, plainly: topic: (teachTopic, the engine's AddTopic) puts the topic on the list (the
// game teaches it through the Tribunal intro, Apelles Matius's line, which this scenario does
// not play). Not learntopic:, which only feeds the topic sync: the first run opened Asciene's
// window with an EMPTY topic list (a ?start= character knows no topics) and failed not-offered.
// Her INFOs for it (Tribunal.esm) have no filter a fresh character fails: with TR_DBAttack
// unset and C3_DestroyDagoth not 50 the last one answers, the choice menu (1 = the DB answer).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Ebonheart, Grand Council Chambers" is a valid ?start= cell and Asciene is in it.
//   - with no Dagoth-destroyed journal the first INFO for her topic is the choice menu whose
//     value 1 is the DB-attack answer (INFO 25282287292091227193 follows it).
//   - the cell mirror shows the interior's name, compared case-insensitively.
// SKIPS without Tribunal.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, LONG, cellOf, dist, poseOf, srvMatching } from './_journey.mjs';
import { choose, goodbye, pickTopic, stageOf, talkTo, teachTopic } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = 'Ebonheart, Grand Council Chambers', NPC = 'asciene rane', TOPIC = 'transport to mournhold';
const PALACE = 'mournhold, royal palace: reception area', QUEST = 'tr_dbattack';
const DB_ANSWER = '25282287292091227193'; // Journal TR_DBAttack 60 / StartScript MHTransportScript / Goodbye

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Tribunal.esm'))) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: START };
  const a = await ctx.launchClient('mh-a', '', boot);
  const b = await ctx.launchClient('mh-b', '', boot);
  const noise0 = srvMatching(ctx, /rubber|kick|teleport.*refus/i).length;
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 180_000, `${c.name} sees ${NPC} in "${START}" (cell is "${await cellOf(c)}")`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
    await teachTopic(c, TOPIC); // before talkTo: the window reads its list when it opens
  }

  // --- 1-2. both talk at once, both ask and answer.
  await talkTo(ctx, a, NPC, { side: 0 });
  await talkTo(ctx, b, NPC, { side: Math.PI });
  for (const c of [a, b]) await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${NPC}`);
  for (const c of [a, b]) {
    await pickTopic(c, TOPIC);
    await choose(c, 1, { expectInfo: DB_ANSWER });
  }
  // OT3-625: the answer ends in Goodbye, which leaves the window open on its Goodbye link, and
  // MHTransportScript opens with `if ( MenuMode == 1 ) return`: the jump waits for the click on
  // Goodbye, as in the game. Sweeps 3 and 4 never clicked it and waited at Asciene for 60 s.
  for (const c of [a, b]) await goodbye(c);

  // --- 3. both land in the palace, each with its own journal entry.
  for (const c of [a, b]) {
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(PALACE)}`, LONG, `${c.name} never arrived in the Royal Palace Reception Area (cell "${await cellOf(c)}")`);
    assert.equal(await stageOf(c, QUEST), 60, `${c.name}: ${QUEST} is ${await stageOf(c, QUEST)}, not 60`);
  }

  // --- 4. same cell, seen by each other, and it sticks.
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined`, 120_000, "B draws A in the palace");
  const [pa, pb] = [await poseOf(a), await poseOf(b)];
  const bx = await b.eval(`JSON.stringify(${row})`);
  const seen = JSON.parse(bx);
  assert.ok(dist(seen, pb) < 1500, `B's puppet of A is ${Math.round(dist(seen, pb))} u from B (A at ${JSON.stringify(pa)})`);
  await ctx.sleep(10_000);
  for (const c of [a, b]) assert.equal((await cellOf(c)).toLowerCase(), PALACE, `${c.name} was pulled out of the palace`);

  // --- 5. quiet.
  const noise = srvMatching(ctx, /rubber|kick|teleport.*refus/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the trip: ${JSON.stringify(noise).slice(0, 500)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: both players were teleported from Ebonheart to the Mournhold palace by real dialogue, each with its own journal entry, and saw each other there');
}
