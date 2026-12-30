// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2454: TWO VAMPIRES OF ONE CLAN IN A PARTY: WHOM MY FRIEND KILLS COSTS ONLY THEM (finding 2740, OT3-3684). Clan Quarra,
// all in one hall: Druscashti, Lower Level.
// What it proves, B standing beside A all the time and doing nothing:
//   1. CONTROL: the party hands steps on here: both stand at VA_VampCult 40, A comes to 50, and B reads 50.
//   2. B may feed on the clan's cattle (VA_VampAmulet 40), A has not come that far. A kills one, and the server hands that
//      death to A and not to B: B still reads 40, not 50 ("no longer"), and the quest does not begin for A.
//   3. The server's records say the same.
// RED ON THE CHRISTMAS IMAGES (40fbfa0f6): the death is handed to B as well, and B reads VA_VampAmulet 50 on the page and in the
// record: one fault, told up to three times. GREEN needs a server image with the mend; tables and engine do not matter.
// Whoever kills one themselves pays: s1751.
// SEAMS (logged): the clan by StartScript Vampire_Quarra_PC, the way by PositionCell, the stages 40, 50 and the right by quest:,
// the kill by hitn: through the peer's holder.
// Pinned to the retail master by server/test/scenarios2454.test.ts.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, SEYDA, killUntil, partyUp, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, findings, jump, pair, seam, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';
import { START, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const LAIR = 'Druscashti, Lower Level', HEAD = 'volrina quarra', HEAD_AT = { x: -137, y: -1556, z: -1776 };
/** Between these two lies nothing, and neither is a step that credit leaves to each one alone. */
export const CULT = { quest: 'va_vampcult', both: 40, handedOn: 50 };
export const RIGHT = { quest: 'va_vampamulet', may: 40, lost: 50 };
export const LIST = 'in_vamp_cattle_qua';
export const CATTLE = ['cattle_arg_f01', 'cattle_arg_f02', 'cattle_arg_m01', 'cattle_bos_f01', 'cattle_bos_m01', 'cattle_orc_f01', 'cattle_orc_m01'];
const WAIT = 25_000; // for something that must not come: the control's own step is there well within it, or part 1 fails

const probe = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'quarra', START.cell); // not in the lair: it attacks whoever is not of the clan yet
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(START.rec), 180_000, `${c.name} sees ${START.rec}`);
    await turnInto('quarra')(ctx, c);
    await stageByHook(ctx, c, CULT.quest, CULT.both, 's1722 plays the order');
    await jump(ctx, c, START.rec, LAIR, HEAD_AT, 'the way to the lair is not played');
  }
  for (const c of [a, b]) await c.waitFor(standingExpr(HEAD), 120_000, `${c.name} sees ${HEAD}`);
  await partyUp(ctx, a, [[b, 'quarra-b']]);

  // --- 1. the control: without it "B did not move" would say nothing.
  await stageByHook(ctx, a, CULT.quest, CULT.handedOn, 'the rumour is not asked for');
  assert.ok(await stageWithin(b, CULT.quest, CULT.handedOn, WAIT),
    `CONTROL: B, beside A and in A's party, was not handed ${CULT.quest} ${CULT.handedOn} (reads ${await stageNow(b, CULT.quest)}): the rest of this run proves nothing`);
  ctx.log('ok: the party hands an ordinary step on to B');

  // --- 2. A kills one of the cattle.
  await stageByHook(ctx, b, RIGHT.quest, RIGHT.may, 'the amulet and the twelve rivals are not played');
  await ctx.sleep(5_000);
  assert.equal(await stageNow(a, RIGHT.quest), null, `B's right was handed to A: A's own ${RIGHT.quest} must not have begun`);
  let cow;
  for (const until = Date.now() + 90_000; Date.now() < until && !cow; await ctx.sleep(2_000)) {
    const [p, q] = [await probe(a), await probe(b)];
    cow = CATTLE.find((r) => p[r] && !p[r].dead && q[r] && !q[r].dead);
  }
  assert.ok(cow, `A and B see none of the cattle standing in ${LAIR} (A's probe: ${Object.keys(await probe(a)).join(' ')})`);
  seam(ctx, a, `${cow} killed by hitn: blows through the peer's holder`);
  const grants = () => srvEvents(ctx, 'quest.ondeath_grant'), before = grants().length;
  const k = await killUntil(ctx, a, cow, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `A could not kill ${cow} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await a.cmd('bounty:0');
  // The server's own word on who hears this death: with it, "B did not move" is no silence. A is always in it, for A struck the blow.
  let heard;
  for (const until = Date.now() + 60_000; Date.now() < until && !heard; await ctx.sleep(500)) heard = grants().slice(before).find((e) => (e.to ?? []).includes(a.name));
  assert.ok(heard, `the server never handed the death of ${cow} to A, who killed it: nothing can be said about B`);
  ctx.log(`the server hands the death of ${cow} to: ${heard.to.join(', ')}`);
  if (heard.to.includes(b.name)) f.add(`finding 2740: the server hands the death of ${cow}, which A killed, to B as well`);
  if (await stageWithin(b, RIGHT.quest, RIGHT.lost, WAIT)) f.add(`finding 2740: A killed ${cow}, and B, who struck nobody, reads ${RIGHT.quest} ${RIGHT.lost}: B may not feed on the cattle any more`);
  else assert.equal(await stageNow(b, RIGHT.quest), RIGHT.may, `B's ${RIGHT.quest} moved`);
  if ((await stageNow(a, RIGHT.quest)) !== null) f.add(`A's own ${RIGHT.quest} began with the kill (${await stageNow(a, RIGHT.quest)})`);

  // --- 3. the server's records. After a finding they only repeat it, so each says what it holds.
  await ctx.sleep(6_000);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [who, d, quest, want] of [['A', da, CULT.quest, CULT.handedOn], ['B', db, CULT.quest, CULT.handedOn], ['B', db, RIGHT.quest, RIGHT.may]]) {
    if (storedStage(d, quest) !== want) f.add(`the server's record of ${who} holds ${quest} at ${storedStage(d, quest)}, not ${want}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('two vampires of one clan');
  ctx.log("PASS: whom A killed cost A alone; B still has the right to the clan's cattle");
}
