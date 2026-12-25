// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1605: A WRIT HOLDER WHO PARTIES UP MID-FIGHT AND HELPS KILL THE FORK COPY GETS THE TARGET'S
// OnDeath JOURNAL, AND THE STAGE STAYS (OT3-1691, OT3-1063 finding 197).
// Galasa Uvayn (Vivec, Hlaalu Treasury; Fight 30) runs BILL_MT_WritGalasa: on OnDeath, with
// GetJournalIndex MT_WritGalasa > 0, Player->Journal MT_WritGalasa 80 (seen) or 90 (unseen); both
// read from Morrowind.esm by server/test/s1605plan.test.ts. A, unpartied and without the writ,
// strikes her: the fight forks into A's phase (A's fact on her: 'forked'). Before 2b0ee6cbe B, who
// joined A's party mid-fight and helped, was refused the copy's OnDeath (ownWorldAgrees read A's
// 'forked' against B's none: quest.ondeath_not_own_world), and with finding 196's dead fact Galasa
// was dead in B's world while B's writ sat at 10 for good.
// Asserted:
//   1. B holds MT_WritGalasa 10 (quest: SEAM; s485 plays a real writ hand-out); A holds nothing.
//   2. A strikes Galasa unpartied: phase.fork; B still sees her standing.
//   3. A invites B, B accepts and strikes too; A finishes her.
//   4. B's journal reads 80 or 90 within 30 s; no quest.ondeath_not_own_world names B for her.
//   5. A, with no writ, stays at none (the script's guard is per character).
//   6. B leaves the party: within 60 s Galasa does not stand in B's world, and B's stage holds.
//   7. B relogs: the stage is still 80/90 and the server's record agrees.
// SEAMS (logged): the writ (quest:), the blows (hitn:), the party (social:).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a ?start= in the Hlaalu Treasury lands both within
// reach of Galasa; the peer holds the interior; B's partied view moves into A's fork in time for
// B's blows to land on the copy (B is an owner of the death only as a fighter or witness).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time (node --check only).
import { RETAIL, SCRIPT_CLASSES_RULES, STEP, hitUntil, killUntil, partyUp, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { partySizeExpr, toughen } from './_journey.mjs';
import { MARKS, findings, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
// The withheld OnDeath is the server's grant (quests.sendOnDeath), which exists only with the script
// classes on; with them off every engine runs the script on its own copy.
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CELL = 'Vivec, Hlaalu Treasury';
export const GALASA = 'galasa uvayn';
export const WRIT = 'mt_writgalasa';
export const KILL_STAGES = [80, 90];

/** quest.ondeath_not_own_world lines (server.ts: { recordId, members }) from `from` on that refuse `name` the OnDeath of `rec`. */
export const refusedFor = (lines, name, rec, from = 0) => lines.slice(from)
  .filter((e) => [].concat(e.members ?? []).includes(name) && String(e.recordId ?? '').toLowerCase() === rec);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'fw', CELL);
  for (const c of [a, b]) await c.waitFor(standingExpr(GALASA), 180_000, `${c.name} sees ${GALASA} in "${CELL}"`);

  for (const c of [a, b]) await waitClasses(c);
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 3)]); // she is level 17 and strikes back while the party forms

  // --- 1. the writ is B's only.
  await stageByHook(ctx, b, WRIT, 10, 'B holds the writ; s485 plays a real hand-out');
  if ((await stageNow(a, WRIT)) !== null) throw new Error(`A already has ${WRIT}`);

  // --- 2. A forks the fight alone.
  const forks0 = srvEvents(ctx, 'phase.fork').length, ref0 = srvEvents(ctx, 'quest.ondeath_not_own_world').length;
  seam(ctx, a, `strikes ${GALASA} by hitn: blows`);
  await hitUntil(ctx, a, GALASA, 'false', { dmg: 5, budgetMs: 3_000 });
  if (!srvEvents(ctx, 'phase.fork').slice(forks0)[0]) f.add(`${a.name}'s blow on ${GALASA} forked nothing: the scene is not finding 197's`);
  if (!(await b.eval(standingExpr(GALASA)))) f.add(`${b.name} (unpartied) does not see ${GALASA} standing after ${a.name}'s first blow`);

  // --- 3. B joins mid-fight and helps; A kills.
  await partyUp(ctx, a, [[b, 'fw-b']]);
  await b.waitFor(standingExpr(GALASA), STEP, `${b.name} sees no standing ${GALASA} after following ${a.name}`);
  seam(ctx, b, `strikes ${GALASA} by hitn: blows`);
  await hitUntil(ctx, b, GALASA, 'false', { dmg: 10, budgetMs: 4_500 });
  const k = await killUntil(ctx, a, GALASA, { dmg: 80, budgetMs: 120_000 });
  if (k.n < 0) throw new Error(`${a.name} never killed ${GALASA} (${k.how}${k.why ? `: ${k.why}` : ''})`);

  // --- 4. B's OnDeath stage.
  for (const until = Date.now() + 30_000; Date.now() < until && !KILL_STAGES.includes(await stageNow(b, WRIT));) await ctx.sleep(1_000);
  const sb = await stageNow(b, WRIT);
  if (!KILL_STAGES.includes(sb)) f.add(`${b.name} helped kill ${GALASA} holding the writ and reads ${WRIT} ${sb}, not 80/90 (finding 197)`);
  const refused = refusedFor(srvEvents(ctx, 'quest.ondeath_not_own_world'), b.name, GALASA, ref0);
  if (refused.length) f.add(`the server refused ${b.name} ${GALASA}'s OnDeath: ${JSON.stringify(refused[0])}`);

  // --- 5. A has no writ: the script's guard keeps A out.
  const sa = await stageNow(a, WRIT);
  if (sa !== null && sa !== 0) f.add(`${a.name} holds no writ and reads ${WRIT} ${sa} after the kill`);

  // --- 6. the split.
  await b.cmd('social:PartyLeave:');
  await b.waitFor(partySizeExpr(0), STEP, `${b.name} is still in the party after PartyLeave`);
  for (const t0 = Date.now(); Date.now() - t0 < 60_000; await ctx.sleep(2_000)) {
    if (await b.eval(standingExpr(GALASA))) { f.add(`${GALASA} stands again in ${b.name}'s world after the split`); break; }
  }
  if ((await stageNow(b, WRIT)) !== sb) f.add(`${b.name}'s ${WRIT} moved ${sb} -> ${await stageNow(b, WRIT)} after the split`);

  // --- 7. relog.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'fw', boot);
  if (KILL_STAGES.includes(sb)) {
    await reaches(b, WRIT, sb, `${b.name}'s relog`);
    const st = storedStage(await stored(ctx, MARKS.b), WRIT);
    if (st !== sb) f.add(`the server's record of ${b.name} holds ${WRIT} at ${st}, not ${sb}`);
  }
  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1605 a mid-fight joiner gets the writ target\'s OnDeath');
  ctx.log(`PASS: ${b.name} joined mid-fight, ${GALASA}'s copy died, ${WRIT} ${sb} for ${b.name} and none for ${a.name}, kept after the split and a relog`);
}
