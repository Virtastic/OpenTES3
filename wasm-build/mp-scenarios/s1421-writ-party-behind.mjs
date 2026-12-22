// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1421: A WRIT IN A PARTY WHOSE MEMBERS' STAGES DIFFER BY MORE THAN ONE. Ticket OT3-1052
// (hand-written gap 2: "a writ kill in a party where the members' stages differ by more than one
// (partyCredit "adjacent" refuses the copy; s1162 logs which path B's stage took)"). s1162 plays
// the party whose two members both hold the writ at 10 and are in the same room for the kill; this
// is the other case: B holds the writ at 10 and A, in the same party, carries it all the way to
// the hand-in while B stands beside Eno Hlaalu. The writ's stages are 10, 80, 90, 100, 110
// (MT_WritSaren; the planner's list, pinned by server/test/s1421plan.test.ts), so A's hand-in
// writes 100 or 110 and B at 10 is two or three stages behind. The rule (server/src/core/quests.ts
// creditParty, [rules] partyCredit "adjacent", the default): a member further behind than the stage
// right before is NOT moved up (that would skip the kill and the target's OnDeath effects: the
// writ would be handed in with no kill), is paid as a helper and the server logs
// quest.party_credit_gap with the skipped stages. Steps:
//   1. both Morag Tong members (faction: SEAM), A invites B; both take Eno's "toris saren"
//      (INFO 13937285692277523983): 10, writ_saren each.
//   2. A alone goes to Saren Manor (SEAM) and kills Toris Saren (hitn: blows): 80 or 90. B waits in
//      Eno's hall in another cell: no credit (a member in another cell is not co-present), so B
//      reads 10 (FINDING otherwise: a kill credited across cells).
//   3. A is placed back in the hall, beside B, and hands in: Eno's "toris saren" at 80
//      (252632453295095407, 100) or 90 (2749526863171126654, 110), +500 gold. B is NOT moved to
//      100/110 (FINDING: the writ was handed in by someone else's kill), quest.party_credit_gap for
//      MT_WritSaren names B with have 10 and the skipped stages 80 and 90 (FINDING otherwise: the
//      rule did not decide), and B's gold is logged.
//   4. B, now still at 10, goes to the manor alone: Toris stands there for B (A's kill is A's
//      corpse); B kills him: 80 or 90 by B's own engine.
//   5. B hands in on its own: its own 100/110 and +500 gold once. A's stage stays and A's gold moves
//      only by the helper reward: A stands beside B in the hall, at the keyboard and past the stage,
//      so the server pays A as a helper (server/src/core/helperrewards.ts: 40 gold, party.helper_reward).
//   6. both relog with fresh browsers: the stages and the server's records are each one's own.
// THE HOOKS: faction:, mwscript: (the trips), social: (the party), hitn: (the blows), toughen,
// bot: (dialogue). ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the manor door's landing is near Toris
// Saren (s1162's); a character in the hall is not co-present with one in the manor.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { GOLD, countOf, factionOf, toughen } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, stageNow, stored, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const CELL = 'Vivec, Arena Hidden Area';
export const ENO = 'eno hlaalu';
export const TORIS = 'toris saren';
export const SAREN = 'mt_writsaren';
export const INFO = { take: '13937285692277523983', paid80: '252632453295095407', paid90: '2749526863171126654' };
export const MANOR = { line: 'Player->PositionCell 1474 261 -174 0 "Vivec, Saren Manor"', re: /^vivec, saren manor$/i, via: 'in_v_s_trapdoor_01' }; // s1162's
export const HALL = { line: 'Player->PositionCell 540 298 25 0 "Vivec, Arena Hidden Area"', re: /^vivec, arena hidden area$/i }; // s1162's
const PAY = 500;

const member = async (c) => { const f = await factionOf(c, 'morag tong'); return f !== undefined && f !== null && String(f) !== ''; };
const killStage = (s) => s === 80 || s === 90;
/** The gold the server paid `name` as a helper for the writ's stages (its party.helper_reward lines). */
export const helperPay = (events, name) => events.filter((e) => e.helper === name && String(e.questId).toLowerCase() === SAREN)
  .reduce((n, e) => n + Number(e.gold), 0);

/** `c` goes to Saren Manor and kills Toris (a blow-by-blow kill through the peer): the stage it reaches. */
async function killToris(ctx, c, from) {
  seam(ctx, c, `the walk to Saren Manor is not played: ${MANOR.line}`);
  await scriptMove(ctx, c, from, MANOR.line, MANOR.re, 'placed in Saren Manor');
  await c.waitFor(standingExpr(TORIS), 120_000, `${c.name} sees ${TORIS}`);
  await toughen(ctx, c, 3);
  const k = await killUntil(ctx, c, TORIS, { dmg: 60, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `${c.name} never killed ${TORIS} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  for (const until = Date.now() + 30_000; Date.now() < until && !killStage(await stageNow(c, SAREN));) await ctx.sleep(1_000);
  const s = await stageNow(c, SAREN);
  assert.ok(killStage(s), `${c.name} killed ${TORIS} holding the writ and its journal reads ${s}, not 80 or 90`);
  ctx.log(`ok: ${c.name} killed ${TORIS} (${k.n} blows, ${k.how}): ${SAREN} ${s}`);
  return s;
}
/** Back in the hall and Eno's hand-in at `st` (80 or 90). */
async function handIn(ctx, c, st, side) {
  const gold0 = await countOf(c, GOLD);
  await converse(ctx, c, ENO, [{ topic: 'toris saren', expectInfo: st === 80 ? INFO.paid80 : INFO.paid90 }], { side });
  await reaches(c, SAREN, st === 80 ? 100 : 110, `${c.name}'s hand-in`);
  await ctx.sleep(2_000);
  return (await countOf(c, GOLD)) - gold0;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'wpb', CELL);

  // --- 1. members, the party, both take the writ.
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    assert.equal(await stageNow(c, SAREN), null, `${c.name} already has ${SAREN}`);
    seam(ctx, c, 'a Morag Tong member by the faction: hook (s485 plays the real join)');
    await c.cmd('faction:morag tong:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Morag Tong member after the faction: hook`);
  }
  await partyUp(ctx, a, [[b, 'wpb-b']]);
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, ENO, [{ topic: 'toris saren', expectInfo: INFO.take }], { side });
    await reaches(c, SAREN, 10, `Eno's "toris saren" (INFO ${INFO.take})`);
  }
  ctx.log('ok: A and B are in a party and both hold the Saren writ (10)');

  // --- 2. A's kill, B in the hall.
  const marks = { pc: srvEvents(ctx, 'quest.party_credit').length, gap: srvEvents(ctx, 'quest.party_credit_gap').length };
  const sa = await killToris(ctx, a, ENO);
  await ctx.sleep(8_000);
  if ((await stageNow(b, SAREN)) !== 10) f.add(`B waited in another cell and reads ${SAREN} ${await stageNow(b, SAREN)} after A's kill: the kill was credited across cells`);

  // --- 3. A's hand-in beside B.
  seam(ctx, a, `placed back in ${CELL}: ${HALL.line}`);
  await scriptMove(ctx, a, MANOR.via, HALL.line, HALL.re, `placed back in ${CELL}`);
  const goldB0 = await countOf(b, GOLD);
  const paidA = await handIn(ctx, a, sa, 0);
  assert.equal(paidA, PAY, `A was paid ${paidA} gold for the writ, not ${PAY}`);
  await ctx.sleep(6_000);
  const sb = await stageNow(b, SAREN);
  const gaps = srvEvents(ctx, 'quest.party_credit_gap').slice(marks.gap).filter((e) => String(e.questId).toLowerCase() === SAREN);
  const credits = srvEvents(ctx, 'quest.party_credit').slice(marks.pc).filter((e) => String(e.questId).toLowerCase() === SAREN);
  ctx.log(`B's ${SAREN} after A's hand-in: ${sb}; gap lines ${JSON.stringify(gaps)}; credit lines ${JSON.stringify(credits)}; B's gold ${goldB0} -> ${await countOf(b, GOLD)}`);
  if (sb !== 10) f.add(`B, still at ${SAREN} 10 (no kill), reads ${sb} after A's hand-in (80/90 skipped): the party credit copied a stage two or three behind (partyCredit "adjacent" must refuse)`);
  const forB = gaps.filter((e) => e.have === 10);
  if (forB.length === 0) f.add(`no quest.party_credit_gap for ${SAREN} with have 10: the rule did not decide on A's hand-in (credit lines ${credits.length})`);
  else if (!forB.some((e) => [].concat(e.skipped ?? []).includes(80))) f.add(`the gap line does not name the skipped stage 80: ${JSON.stringify(forB[0])}`);
  const helpB = helperPay(srvEvents(ctx, 'party.helper_reward'), b.name);
  const gainB = (await countOf(b, GOLD)) - goldB0;
  if (gainB !== helpB) f.add(`B's gold moved by ${gainB} with A's hand-in; the server paid B ${helpB} as a helper (the writ's ${PAY} belong to whoever made the kill)`);
  assert.ok(sb !== null, 'B lost its writ');

  // --- 4. B's own kill, A in the hall.
  const goldA1 = await countOf(a, GOLD);
  const sbk = await killToris(ctx, b, ENO);
  await ctx.sleep(6_000);
  if ((await stageNow(a, SAREN)) !== (sa === 80 ? 100 : 110)) f.add(`B's kill moved A's ${SAREN} to ${await stageNow(a, SAREN)}`);

  // --- 5. B's hand-in. A, beside B and past the stage, is paid as a helper (goldA1 is read before it).
  const helpA0 = helperPay(srvEvents(ctx, 'party.helper_reward'), a.name);
  seam(ctx, b, `placed back in ${CELL}: ${HALL.line}`);
  await scriptMove(ctx, b, MANOR.via, HALL.line, HALL.re, `placed back in ${CELL}`);
  const paidB = await handIn(ctx, b, sbk, Math.PI);
  assert.equal(paidB, PAY, `B was paid ${paidB} gold for its own writ, not ${PAY}`);
  await ctx.sleep(3_000);
  const helpA = helperPay(srvEvents(ctx, 'party.helper_reward'), a.name) - helpA0;
  assert.ok(helpA < PAY, `the server paid A ${helpA} gold as a helper for B's hand-in`);
  assert.equal(await countOf(a, GOLD), goldA1 + helpA, `A's gold moved by more than the ${helpA} the server paid A as a helper when B handed in`);
  ctx.log(`ok: B did its own kill (${sbk}) and was paid ${PAY} once; A was paid ${PAY} once (and ${helpA} as B's helper)`);

  // --- 6. fresh logins, the stored records.
  await ctx.sleep(6_000);
  const live = { a: await stageNow(a, SAREN), b: await stageNow(b, SAREN) };
  [a, b] = await relogBoth(ctx, a, b, 'wpb', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  assert.equal(await stageNow(a, SAREN), live.a, `A came back with ${SAREN} at ${await stageNow(a, SAREN)}, not ${live.a}`);
  assert.equal(await stageNow(b, SAREN), live.b, `B came back with ${SAREN} at ${await stageNow(b, SAREN)}, not ${live.b}`);
  assert.equal(storedStage(da, SAREN), live.a, `the server's record of A holds ${SAREN} at ${storedStage(da, SAREN)}`);
  assert.equal(storedStage(db, SAREN), live.b, `the server's record of B holds ${SAREN} at ${storedStage(db, SAREN)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('a writ in a party whose members are more than one stage apart');
  ctx.log('PASS: the party credit refused to carry B past a kill it had not made; B did its own kill and was paid once, A once, and the records and a relog kept both');
}
