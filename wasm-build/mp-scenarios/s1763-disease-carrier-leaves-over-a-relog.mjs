// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1763: TANUSEA VELOTH LEAVES VIVEC OVER A LOGOUT (TT_DiseaseCarrier, finding 469), for two strangers. Her own line starts
// TeleportTanusea ON HER; it waits until the player is out of Vivec, then moves "the NPC I run on" to Tel Fyr. A relog in
// between used to start it again on nobody. The ids, read from Morrowind.esm (pinned by server/test/s1763plan.test.ts):
//   1. Endryn Llethan (Vivec, High Fane), "leave vivec city": 10 for both.
//   2. A, with the sermons in the pack, talks to Tanusea (Vivec, Arena Pit) and chooses the quote: 50. A is still in Vivec: she
//      stays. A logs out and in, there.
//   3. A goes to the Tower of Tel Fyr: she comes to the Hall of Fyr for A. In B's world she still stands in the Arena Pit.
//   4. B talks to her too (50), leaves without a relog and finds her in the hall as well.
//   5. Both tell Endryn: 100 and 2 p_cure_blight_s each.
// SEAMS (logged): Temple rank 1 (faction:), bk_saryonissermons (give:), the trips (mwscript: PositionCell), topics taught.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landings stand on the floor; nobody in the Arena Pit attacks a passer-by.
// RETAIL DATA + an engine and a server with OT3-1879 (rebake) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, standingExpr } from './_phase.mjs';
import { countOf, countUntil, relogFresh } from './_journey.mjs';
import { findings, pair, reaches, seam, stageNow } from './_trib.mjs';
import { converse, handOver, scriptMove, seamRank } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const Q = 'tt_diseasecarrier', ENDRYN = 'endryn llethan', TANUSEA = 'tanusea veloth', TOPIC = 'leave vivec city';
export const SERMONS = 'bk_saryonissermons', POTION = 'p_cure_blight_s';
export const INFO = { sent: '24430171603270027182', menu: '133008502190907681', quote: '1898827038256910530', done: '2571219538167074711' };
export const SPOTS = {
  fane: { cell: 'Vivec, High Fane', via: 'tholer saryoni', at: [-1150, -234, -553], re: /^vivec, high fane$/i }, // s1161's landing
  pit: { cell: 'Vivec, Arena Pit', via: 'vilyn rervam', at: [792, 1034, -83], re: /^vivec, arena pit$/i },
  hall: { cell: 'Tower of Tel Fyr, Hall of Fyr', via: 'alfe fyr', at: [4793, 3911, 14330], re: /^tower of tel fyr, hall of fyr$/i }, // 60 u from where the script puts her
};

async function go(ctx, c, from, to) {
  seam(ctx, c, `the trip from ${from.cell} to ${to.cell} is not played`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${to.at.join(' ')} 0 "${to.cell}"`, to.re, `placed in ${to.cell}`);
}
async function persuade(ctx, c, side) {
  await c.waitFor(standingExpr(TANUSEA), 120_000, `${c.name} sees ${TANUSEA} in the Arena Pit`);
  await converse(ctx, c, TANUSEA, [{ topic: TOPIC, expectInfo: INFO.menu }, { choice: 1, expectInfo: INFO.quote }], { side });
  await reaches(c, Q, 50, 'the quote persuades her');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dc', SPOTS.fane.cell);

  // --- 1. the order.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(ENDRYN), 180_000, `${c.name} sees ${ENDRYN}`);
    await seamRank(ctx, c, 'temple', 1, 's484 plays the real join');
    await converse(ctx, c, ENDRYN, [{ topic: TOPIC, expectInfo: INFO.sent }], { side });
    await reaches(c, Q, 10, 'Endryn sends them to Tanusea');
    await handOver(ctx, c, SERMONS, 1, "Saryoni's Sermons, sold by the Temple's booksellers");
    await go(ctx, c, SPOTS.fane, SPOTS.pit);
  }

  // --- 2. A persuades her and logs out before leaving the city.
  await persuade(ctx, a, 0);
  await ctx.sleep(6_000); // GlobalScriptsUpdate, with the script's target
  assert.ok(await a.eval(standingExpr(TANUSEA)), 'she left while A was still in Vivec');
  if ((await stageNow(b, Q)) !== 10) f.add(`A's words moved B's ${Q} to ${await stageNow(b, Q)}`);
  a = await relogFresh(ctx, a, 'dc-a', boot);
  await a.waitFor(standingExpr(TANUSEA), 180_000, `A, back in the Arena Pit, sees ${TANUSEA}: A never left Vivec`);
  assert.equal(await stageNow(a, Q), 50, 'A after the relog');

  // --- 3. A leaves Vivec.
  await go(ctx, a, SPOTS.pit, SPOTS.hall);
  await a.waitFor(standingExpr(TANUSEA), 90_000, `${TANUSEA} never came to the Hall of Fyr for A: after the relog TeleportTanusea runs on nobody (finding 469)`);
  await ctx.sleep(5_000);
  if (!(await b.eval(standingExpr(TANUSEA)))) f.add(`${TANUSEA} left the Arena Pit on B's screen when she left for A`);
  ctx.log('ok: she came to Tel Fyr for A after a relog, and still stands in the Arena Pit for B');

  // --- 4. B, without a relog.
  await persuade(ctx, b, Math.PI);
  await go(ctx, b, SPOTS.pit, SPOTS.hall);
  await b.waitFor(standingExpr(TANUSEA), 90_000, `${TANUSEA} never came to the Hall of Fyr for B`);

  // --- 5. the hand-in.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await go(ctx, c, SPOTS.hall, SPOTS.fane);
    await c.waitFor(standingExpr(ENDRYN), 120_000, `${c.name} sees ${ENDRYN} again`);
    const had = await countOf(c, POTION);
    await converse(ctx, c, ENDRYN, [{ topic: TOPIC, expectInfo: INFO.done }], { side });
    await reaches(c, Q, 100, 'Endryn hears that she left');
    assert.equal(await countUntil(ctx, c, POTION, (n) => n >= had + 2), had + 2, `${c.name} was not given 2 ${POTION}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the disease carrier for two players');
  ctx.log('PASS: Tanusea Veloth left Vivec for each player on their own, for A across a logout, and both were rewarded');
}
