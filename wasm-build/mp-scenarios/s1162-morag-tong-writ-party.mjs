// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1162: A MORAG TONG WRIT CARRIED OUT BY A PARTY, AND THE WRIT SERIES' GATE PER CHARACTER. Ticket
// OT3-1030 (the full-game map: "the Morag Tong's middle (the writs ...)"; s485 plays the first writ
// for two players apart, s430 a writ kill with a bystander OUTSIDE a party, s494 the line's end).
// What no scenario showed: two members IN A PARTY, both holding the same writ, and one kill. The
// party rule (OT3-90, server/src/core/quests.ts creditParty; OT3-292 killeffects sharesKill): a
// co-present member at the keyboard shares a fighter's kill, so B's own engine report of the target's
// OnDeath stage is B's, and (under [rules] partyCredit) the stage A reaches may be copied to B.
// Then the next writs are gated per character: MT_WritSadus wants MT_WritYasalmibaal AND
// MT_WritSaren at 100, and only A has Yasalmibaal.
// The ids, read from Morrowind.esm (pinned by server/test/s1162plan.test.ts), every writ line said
// by any Morag Tong member of rank 7 (Eno Hlaalu, the Grandmaster, in "Vivec, Arena Hidden Area"):
//   seams: both Morag Tong members by faction: (s485 plays the real join); A's MT_WritYasalmibaal
//          100 by quest: (s430 plays that writ's kill).
//   take:  "toris saren" = INFO 13937285692277523983: MT_WritSaren 10 and writ_saren.
//   kill:  Toris Saren in "Vivec, Saren Manor" (placed at the manor door's landing: SEAM), killed
//          by A's blows through the peer (hitn:); his script BILL_MT_WritSaren writes, on OnDeath for
//          a player holding the writ, 80 (the killing was seen: the crime level rose) or 90 (unseen).
//   hand:  "toris saren" at 80 = 252632453295095407 (100, 500 gold) or at 90 = 2749526863171126654
//          (110, 500 gold).
//   gate:  "sarayn sadus" with Yasalmibaal and Saren at 100 = 17339245161099829703: MT_WritSadus 10,
//          writ_sadus.
// Steps:
//   1. both join (seam), A has Yasalmibaal (seam); A invites B into a party.
//   2. both take the Saren writ by real dialogue: 10 and the writ each.
//   3. both are placed in Saren Manor; A kills Toris Saren, B stands beside him and never strikes.
//      A reaches 80 or 90. B, a co-present party member holding the same writ, must reach 80 or 90
//      too (FINDING otherwise: the party rule did not give B the shared kill; the server's
//      quest.party_credit*, quest.kill_effect* lines are logged).
//   4. both are placed back with Eno and hand in: each is paid 500 gold once and reads 100 or 110.
//   5. "sarayn sadus": A (Yasalmibaal 100) takes the next writ (10, writ_sadus); B (no Yasalmibaal)
//      is not given it (FINDING otherwise: A's progress opened B's gate).
//   6. both relog with fresh browsers: the stored records and the engines keep each one's stages,
//      B has no MT_WritSadus.
// THE HOOKS: faction:, quest: (seams), social: (the party), mwscript: (the trips), hitn: (the
// blows), toughen (A outlasts the manor's guards), bot: (dialogue).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the manor door's landing is near Toris Saren; A outlasts
// any household guard; Toris's OnDeath runs on B's engine for a kill B saw (scriptClasses off, the
// harness default) or the stage reaches B by the party credit.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { GOLD, countOf, factionOf, toughen } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageNow, stageByHook, stored, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';
import { goodbye } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const CELL = 'Vivec, Arena Hidden Area';
export const ENO = 'eno hlaalu';
export const TORIS = 'toris saren';
export const SAREN = 'mt_writsaren';
export const SADUS = 'mt_writsadus';
export const YASAL = 'mt_writyasalmibaal';
export const INFO = { take: '13937285692277523983', paid80: '252632453295095407', paid90: '2749526863171126654', sadus: '17339245161099829703' };
export const MANOR = { line: 'Player->PositionCell 1474 261 -174 0 "Vivec, Saren Manor"', re: /^vivec, saren manor$/i, via: 'in_v_s_trapdoor_01' }; // the Redoran Plaza door's
export const HALL = { line: 'Player->PositionCell 540 298 25 0 "Vivec, Arena Hidden Area"', re: /^vivec, arena hidden area$/i }; // s485's
const PAY = 500;

const member = async (c) => { const f = await factionOf(c, 'morag tong'); return f !== undefined && f !== null && String(f) !== ''; };
const killStage = (s) => s === 80 || s === 90;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mtp', CELL);

  // --- 1. members; A's earlier writ; the party.
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    for (const q of [SAREN, SADUS, YASAL]) assert.equal(await stageNow(c, q), null, `${c.name} already has ${q}`);
    seam(ctx, c, 'a Morag Tong member by the faction: hook (s485 plays the real join)');
    await c.cmd('faction:morag tong:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Morag Tong member after the faction: hook`);
  }
  await stageByHook(ctx, a, YASAL, 100, "the Yasalmibaal writ is not played (s430 plays its kill)");
  await partyUp(ctx, a, [[b, 'mtp-b']]);
  ctx.log('ok: A and B are in a party');

  // --- 2. both take the Saren writ.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, ENO, [{ topic: 'toris saren', expectInfo: INFO.take }], { side });
    await reaches(c, SAREN, 10, `Eno's "toris saren" (INFO ${INFO.take})`);
    assert.ok((await countOf(c, 'writ_saren')) >= 1, `${c.name} holds no writ_saren`);
  }
  ctx.log('ok: both hold the Saren writ (10)');

  // --- 3. the kill: A strikes, B stands beside.
  for (const c of [a, b]) {
    seam(ctx, c, `the walk to Saren Manor is not played: ${MANOR.line}`);
    await scriptMove(ctx, c, ENO, MANOR.line, MANOR.re, 'placed in Saren Manor');
    await c.waitFor(standingExpr(TORIS), 120_000, `${c.name} sees ${TORIS}`);
  }
  await toughen(ctx, a, 3);
  const marks = { pc: srvEvents(ctx, 'quest.party_credit').length, gap: srvEvents(ctx, 'quest.party_credit_gap').length };
  const k = await killUntil(ctx, a, TORIS, { dmg: 60, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `A never killed ${TORIS} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  for (const until = Date.now() + 30_000; Date.now() < until && !killStage(await stageNow(a, SAREN));) await ctx.sleep(1_000);
  const sa = await stageNow(a, SAREN);
  assert.ok(killStage(sa), `A killed ${TORIS} holding the writ and its journal reads ${sa}, not 80 or 90 (BILL_MT_WritSaren's OnDeath)`);
  ctx.log(`ok: A killed ${TORIS} (${k.n} blows, ${k.how}): ${SAREN} ${sa}`);
  for (const until = Date.now() + 30_000; Date.now() < until && !killStage(await stageNow(b, SAREN));) await ctx.sleep(1_000);
  const sb = await stageNow(b, SAREN);
  const credit = srvEvents(ctx, 'quest.party_credit').slice(marks.pc).filter((e) => String(e.questId).toLowerCase() === SAREN);
  const gap = srvEvents(ctx, 'quest.party_credit_gap').slice(marks.gap).filter((e) => String(e.questId).toLowerCase() === SAREN);
  ctx.log(`B's ${SAREN} after A's kill: ${sb}; party credit lines ${JSON.stringify(credit)}; gap lines ${JSON.stringify(gap)}`);
  if (!killStage(sb)) f.add(`B, a co-present party member holding the same writ, reads ${SAREN} ${sb} after A's kill: the party rule (OT3-90) did not give B the shared kill`);

  // --- 4. the hand-ins.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    // On a static of the manor: Toris may be gone from this screen (a private corpse).
    await scriptMove(ctx, c, MANOR.via, HALL.line, HALL.re, `placed back in ${CELL}`);
    const st = await stageNow(c, SAREN);
    if (!killStage(st)) { ctx.log(`  (${c.name}: no hand-in: ${SAREN} reads ${st})`); continue; }
    const gold0 = await countOf(c, GOLD);
    await converse(ctx, c, ENO, [{ topic: 'toris saren', expectInfo: st === 80 ? INFO.paid80 : INFO.paid90 }], { side });
    await reaches(c, SAREN, st === 80 ? 100 : 110, 'the hand-in');
    await ctx.sleep(2_000);
    assert.equal(await countOf(c, GOLD), gold0 + PAY, `${c.name} was not paid ${PAY} gold once for the writ`);
    ctx.log(`ok: ${c.name} handed in the Saren writ (${st} -> ${await stageNow(c, SAREN)}, +${PAY} gold)`);
  }

  // --- 5. the next writ's gate, per character.
  await converse(ctx, a, ENO, [{ topic: 'sarayn sadus', expectInfo: INFO.sadus }], { side: 0 });
  await reaches(a, SADUS, 10, `Eno's "sarayn sadus" for A (INFO ${INFO.sadus})`);
  assert.ok((await countOf(a, 'writ_sadus')) >= 1, 'A holds no writ_sadus');
  // OT3-1463 (59a34a14 proof): Morrowind lists a topic only when the speaker has an INFO for it
  // that passes its filters. Every "sarayn sadus" writ line wants MT_WritYasalmibaal 100, so for B
  // the topic stays out of the list even after topic: teaches it: "not-offered" IS the gate
  // holding, never a failure of the step.
  const r = await converse(ctx, b, ENO, [{ topic: 'sarayn sadus' }], { side: Math.PI })
    .catch(async (e) => {
      if (!/not-offered/.test(String(e?.message))) throw e;
      await goodbye(b).catch(() => {});
      return { info: 'not-offered' };
    });
  await ctx.sleep(3_000);
  if (String(r.info) === INFO.sadus || (await stageNow(b, SADUS)) !== null) {
    f.add(`B, without ${YASAL}, was given the Sadus writ (answered ${r.info}, ${SADUS} ${await stageNow(b, SADUS)}): A's progress opened B's gate`);
  } else ctx.log(`ok: B is not given the Sadus writ (answered ${r.info})`);
  if ((await countOf(b, 'writ_sadus')) !== 0) f.add('B holds writ_sadus');

  // --- 6. fresh logins, the stored records.
  await ctx.sleep(6_000);
  const live = { a: await stageNow(a, SAREN), b: await stageNow(b, SAREN) };
  [a, b] = await relogBoth(ctx, a, b, 'mtp', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  assert.equal(await stageNow(a, SAREN), live.a, `A came back with ${SAREN} at ${await stageNow(a, SAREN)}, not ${live.a}`);
  assert.equal(await stageNow(b, SAREN), live.b, `B came back with ${SAREN} at ${await stageNow(b, SAREN)}, not ${live.b}`);
  assert.equal(storedStage(da, SAREN), live.a, `the server's record of A holds ${SAREN} at ${storedStage(da, SAREN)}`);
  assert.equal(storedStage(db, SAREN), live.b, `the server's record of B holds ${SAREN} at ${storedStage(db, SAREN)}`);
  assert.equal(storedStage(da, SADUS), 10, `the server's record of A holds ${SADUS} at ${storedStage(da, SADUS)}`);
  if (storedStage(db, SADUS) !== undefined) f.add(`the server's record of B holds ${SADUS} at ${storedStage(db, SADUS)}`);
  if (storedStage(db, YASAL) !== undefined) f.add(`the server's record of B holds A's ${YASAL} (${storedStage(db, YASAL)})`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a Morag Tong writ in a party');
  ctx.log('PASS: a party carried out one writ together, each paid once, and the next writ opened only for the character whose own writs allow it; the records and a relog kept both');
}
