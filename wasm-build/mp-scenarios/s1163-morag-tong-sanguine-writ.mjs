// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1163: A WRIT WHOSE TARGET CARRIES A SANGUINE ITEM, FOR TWO PLAYERS (MT_WritGuril + MT_S_HornyFist):
// the Morag Tong's middle where its two series meet on one body. Ticket OT3-1030 (the full-game
// map: "the Morag Tong's middle (the writs, the Sanguine items ...)"). Guril Retheran is a writ
// target AND the only carrier of the Sanguine Rose Glove of Horny Fist; the 27 Sanguine items are a
// quest-item set (server/tools/quest-items.mjs: carried by one actor each, so a corpse never runs
// out of it for another character) and each hand-in raises the story global ThreadsWebspinner, the
// count Eno's last Sanguine line wants at 25. Two characters, one Guril, one glove, one counter.
// The ids, read from Morrowind.esm (pinned by server/test/s1163plan.test.ts), Eno Hlaalu in
// "Vivec, Arena Hidden Area":
//   seams: both Morag Tong members (faction:; s485 plays the join); MT_WritSadus and MT_WritVendu
//          at 100 (quest:; the writs before are not played: s1162 plays the series' gate).
//   take:  "guril retheran" = INFO 3151470093212324811: MT_WritGuril 10, writ_guril.
//   kill:  Guril Retheran in "Vivec, The Flowers of Gold" (placed at the Waistworks door's landing:
//          SEAM), killed with blows through the peer (hitn:); BILL_MT_WritGuril writes 80 (seen) or
//          90 (unseen). His glove sanguinerglovehornyfist is the killer's quest loot.
//   hand:  "guril retheran" at 80 = 1377127241514313089, at 90 = 253982127393952961: 100, 1000 gold.
//          "sanguine horny fist" holding the glove = 2977472682592913993, the menu; choice 1 =
//          25647174842010328702: MT_S_HornyFist 100, the glove taken, ThreadsWebspinner + 1.
// Steps:
//   1. both take the writ (not in a party).
//   2. both are placed in the Flowers of Gold. A kills Guril: A reads 80/90 and holds the glove
//      (the server's quest.corpse_loot, or the glove in the pack). B, who never struck: its writ
//      stays 10, no glove, and Guril still STANDS on B's screen (FINDING otherwise: A's kill took the
//      writ's target and the glove from B; then B's half runs on seams, logged).
//   3. B kills its own Guril: 80/90 and its own glove.
//   4. both back with Eno. A hands in the writ (1000 gold) and the glove (MT_S_HornyFist 100,
//      ThreadsWebspinner + 1); B beside A: its journal, its glove and its ThreadsWebspinner do not
//      move. Then B hands in both; A's counter does not move.
//   5. both relog with fresh browsers: MT_WritGuril and MT_S_HornyFist at 100 and ThreadsWebspinner
//      one above where it started, for each, in the engine and in the server's stored record.
// THE HOOKS: faction:, quest:, mwscript: (the trips), hitn:, toughen, bot: (dialogue).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landing is near Guril (he stands at the bottom of the
// cornerclub); the killer's quest loot reaches the pack (OT3-758 pays a private kill's loot);
// both characters outlast the room's other patrons if they take Guril's side.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, privateKillProof, standingExpr } from './_phase.mjs';
import { GOLD, countOf, factionOf, give, globalOf, toughen } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stageByHook, stored, storedGlobal, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const CELL = 'Vivec, Arena Hidden Area';
export const ENO = 'eno hlaalu';
export const GURIL = 'guril retheran';
export const WRIT = 'mt_writguril';
export const ROSE = 'mt_s_hornyfist';
export const GLOVE = 'sanguinerglovehornyfist';
export const COUNTER = 'ThreadsWebspinner';
export const BEFORE = ['mt_writsadus', 'mt_writvendu'];
export const INFO = { take: '3151470093212324811', paid80: '1377127241514313089', paid90: '253982127393952961', roseMenu: '2977472682592913993', rose: '25647174842010328702' };
export const CLUB = { line: 'Player->PositionCell -512 352 -32 0 "Vivec, The Flowers of Gold"', re: /^vivec, the flowers of gold$/i, via: 'rent_vivec_flower_door' }; // the Waistworks door's
export const HALL = { line: 'Player->PositionCell 540 298 25 0 "Vivec, Arena Hidden Area"', re: /^vivec, arena hidden area$/i }; // s485's
const PAY = 1000;
const WATCH = { quests: [WRIT, ROSE], globals: [COUNTER], actors: [] };

const member = async (c) => { const f = await factionOf(c, 'morag tong'); return f !== undefined && f !== null && String(f) !== ''; };
const killStage = (s) => s === 80 || s === 90;
const counterOf = async (c) => Number((await globalOf(c, COUNTER)) ?? 0) || 0;

/** `c` kills Guril; resolves whether it did and holds the glove (findings for what failed). */
async function strike(ctx, c, f) {
  await toughen(ctx, c, 3);
  const k = await killUntil(ctx, c, GURIL, { dmg: 60, every: 1_500, budgetMs: 180_000 });
  if (k.n < 0) { f.add(`${c.name} never killed ${GURIL} (${k.how}${k.why ? `: ${k.why}` : ''})`); return false; }
  for (const until = Date.now() + 30_000; Date.now() < until && !killStage(await stageNow(c, WRIT));) await ctx.sleep(1_000);
  const st = await stageNow(c, WRIT);
  assert.ok(killStage(st), `${c.name} killed ${GURIL} holding the writ and reads ${WRIT} ${st}, not 80 or 90 (BILL_MT_WritGuril's OnDeath)`);
  const proof = await privateKillProof(ctx, c, GURIL, k.marks, { item: GLOVE }).catch((e) => ({ error: e.message }));
  ctx.log(`ok: ${c.name} killed ${GURIL} (${k.n} blows, ${k.how}): ${WRIT} ${st}; the glove: ${JSON.stringify(proof)}`);
  if ((await countOf(c, GLOVE)) < 1) {
    f.add(`${c.name} killed ${GURIL} and holds no ${GLOVE} (the killer's quest loot did not reach the pack)`);
    seam(ctx, c, `${GLOVE} given with give: so the Sanguine hand-in can still be judged`);
    await give(ctx, c, GLOVE, 1);
  }
  return true;
}

async function handIn(ctx, c, side) {
  const st = await stageNow(c, WRIT);
  if (killStage(st)) {
    const gold0 = await countOf(c, GOLD);
    await converse(ctx, c, ENO, [{ topic: 'guril retheran', expectInfo: st === 80 ? INFO.paid80 : INFO.paid90 }], { side });
    await reaches(c, WRIT, 100, 'the writ hand-in');
    await ctx.sleep(2_000);
    assert.equal(await countOf(c, GOLD), gold0 + PAY, `${c.name} was not paid ${PAY} gold once for the writ`);
  } else ctx.log(`  (${c.name}: no writ hand-in: ${WRIT} reads ${st})`);
  const n0 = await counterOf(c);
  await converse(ctx, c, ENO, [{ topic: 'sanguine horny fist', expectInfo: INFO.roseMenu }, { choice: 1, expectInfo: INFO.rose }], { side });
  await reaches(c, ROSE, 100, 'the Sanguine hand-in');
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, GLOVE), 0, `${c.name}: Eno did not take the glove`);
  assert.equal(await counterOf(c), n0 + 1, `${c.name}: ${COUNTER} ${n0} -> ${await counterOf(c)}, not +1`);
  ctx.log(`ok: ${c.name} handed in the writ and the glove (${ROSE} 100, ${COUNTER} ${n0 + 1})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'mts', CELL);

  // --- 1. members, the writs before, the writ.
  const count0 = {};
  for (const [c, side, key] of [[a, 0, 'a'], [b, Math.PI, 'b']]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    for (const q of [WRIT, ROSE]) assert.equal(await stageNow(c, q), null, `${c.name} already has ${q}`);
    seam(ctx, c, 'a Morag Tong member by the faction: hook (s485 plays the real join)');
    await c.cmd('faction:morag tong:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Morag Tong member after the faction: hook`);
    for (const q of BEFORE) await stageByHook(ctx, c, q, 100, 'the writs before Guril are not played (s1162 plays the gate)');
    await converse(ctx, c, ENO, [{ topic: 'guril retheran', expectInfo: INFO.take }], { side });
    await reaches(c, WRIT, 10, `Eno's "guril retheran" (INFO ${INFO.take})`);
    count0[key] = await counterOf(c);
  }
  ctx.log('ok: both hold the Guril writ (10)');

  // --- 2. A's kill; B beside.
  for (const c of [a, b]) {
    seam(ctx, c, `the walk to the Flowers of Gold is not played: ${CLUB.line}`);
    await scriptMove(ctx, c, ENO, CLUB.line, CLUB.re, 'placed in the Flowers of Gold');
    await c.waitFor(standingExpr(GURIL), 120_000, `${c.name} sees ${GURIL}`);
  }
  const b0 = await snapshotOf(b, WATCH);
  assert.ok(await strike(ctx, a, f), 'A could not kill Guril: nothing after this step means anything');
  await ctx.sleep(6_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', `A killed ${GURIL}`));
  if ((await countOf(b, GLOVE)) !== 0) f.add(`B holds ${GLOVE} after A's kill`);
  const bSees = await b.eval(standingExpr(GURIL));

  // --- 3. B's own Guril.
  if (bSees) {
    ctx.log(`ok: ${GURIL} still stands on B's screen after A's kill`);
    await strike(ctx, b, f);
  } else {
    f.add(`${GURIL} is not standing on B's screen after A's kill: A took the writ's target (and its glove) from B`);
    seam(ctx, b, `${GLOVE} given with give: (B's Guril is gone), so the Sanguine hand-in can still be judged`);
    await give(ctx, b, GLOVE, 1);
  }

  // --- 4. the hand-ins, each beside the other.
  for (const c of [a, b]) await scriptMove(ctx, c, CLUB.via, HALL.line, HALL.re, `placed back in ${CELL}`);
  const bBefore = await snapshotOf(b, WATCH);
  const bGlove = await countOf(b, GLOVE);
  await handIn(ctx, a, 0);
  await ctx.sleep(5_000);
  f.add(sameAs(bBefore, await snapshotOf(b, WATCH), 'B', "A handed in the writ and the glove"));
  if ((await countOf(b, GLOVE)) !== bGlove) f.add(`B's ${GLOVE} count moved with A's hand-in (${bGlove} -> ${await countOf(b, GLOVE)})`);
  const aCount = await counterOf(a);
  await handIn(ctx, b, Math.PI);
  await ctx.sleep(5_000);
  if ((await counterOf(a)) !== aCount) f.add(`B's Sanguine hand-in moved A's ${COUNTER} (${aCount} -> ${await counterOf(a)})`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(4_000);
  const writLive = { a: await stageNow(a, WRIT), b: await stageNow(b, WRIT) };
  [a, b] = await relogBoth(ctx, a, b, 'mts', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [c, d, key] of [[a, da, 'a'], [b, db, 'b']]) {
    assert.equal(await stageNow(c, ROSE), 100, `${c.name} came back with ${ROSE} at ${await stageNow(c, ROSE)}`);
    assert.equal(storedStage(d, ROSE), 100, `the server's record of ${c.name} holds ${ROSE} at ${storedStage(d, ROSE)}`);
    assert.equal(await stageNow(c, WRIT), writLive[key], `${c.name} came back with ${WRIT} at ${await stageNow(c, WRIT)}`);
    assert.equal(storedStage(d, WRIT), writLive[key], `the server's record of ${c.name} holds ${WRIT} at ${storedStage(d, WRIT)}`);
    const now = await counterOf(c), st = Number(storedGlobal(d, COUNTER) ?? 0), want = count0[key] + 1;
    if (now !== want) f.add(`${c.name} came back with ${COUNTER} ${now}, not ${want}`);
    if (st !== want) f.add(`the server's record of ${c.name} holds ${COUNTER} ${st}, not ${want}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a Sanguine writ for two players');
  ctx.log("PASS: two players each killed their own Guril, kept their own glove and raised their own ThreadsWebspinner; the records and a relog kept both");
}
