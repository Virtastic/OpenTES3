// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s435: A PARTY TAKES THE SILT STRIDER. The leader travels, the member is asked to follow,
// says yes, and both arrive, each having paid their own fare. Ticket OT3-434 (audit
// player-journey-and-test-coverage.md, missing scenario #8); the prompt rule of 6c082b54 /
// 9b4c3c14 ("follow prompts are a toast, never open Social"). s181 clicks the Travel window
// for ONE player; core/social.ts partyTravel / partyFollow are unit-tested. Nothing ran the
// chain a party runs every evening: the leader's click -> the engine's travel -> player.lua's
// travel watch -> PartyTravel{fare} -> PartyFollowPrompt -> the member's answer ->
// PartyFollowGo -> the member's fare, taken by the server (OT3-450: Trades.charge, a TradeApply), and teleport.
//
// What it proves:
//   1. A (leader) and B party up in Seyda Neen, each with 200 gold.
//   2. A opens the caravaner's Travel window and takes the strider with a REAL click on the
//      destination list (s181's scan). A arrives in another cell and A's fare left A's pack.
//   3. B, who stayed, is ASKED: the partyFollow mirror names A and A's fare; the page shows a
//      toast (window.__omwPrompt, text mentions "follow") and did NOT open the Social panel.
//   4. B says yes (social:PartyFollow:<leader>, what the Social panel's button sends). B
//      arrives in A's cell within 600 u of A, and exactly A's fare left B's pack.
//   5. Both are still there 8 s later (the server did not pull the paid trip back) and still a
//      party of two.
//   6. THE OFFER IS SPENT: a second yes from B is refused cleanly (PartyFollow, no_request:
//      "That travel offer has expired."), costs no second fare and moves nobody.
// NOT COVERED: the 60 s expiry of an unanswered prompt (FOLLOW_TTL_MS); the refusal a late
// answer gets is the same code step 6 asserts.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - s181's click scan hits a destination at this window size (it has been run; this file
//     copies its geometry).
//   - the fare the leader's client reports (gold before the window opened minus gold after the
//     cell change) is the fare paid; it is compared with the leader's own pack delta.
//   - B stays in -2,-9 or a cell visible from it while A boards (B does not move).
// SERVER CONFIG: the harness default (no sim peer needed).
// RETAIL DATA + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, partyUp } from './_phase.mjs';
import { GOLD, STEP, LONG, cellOf, countOf, countUntil, dist, mirror, partySizeExpr, poseOf } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
const CARAVANER = 'darvame hleran'; // Seyda Neen's silt strider
const PURSE = 200;

async function purse(ctx, c) {
  const had = await countOf(c, GOLD);
  // One frame drains the whole queue (s181).
  await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
  const now = await countUntil(ctx, c, GOLD, (n) => n >= had + PURSE, 20_000);
  assert.ok(now >= had + PURSE, `${c.name}: the ${PURSE} gold purse did not arrive (${had} -> ${now})`);
  return now;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('str-a', '', BOOT);
  const b = await ctx.launchClient('str-b', '', BOOT);
  const nameA = acctName(ctx, 'str-a');
  for (const c of [a, b]) { await c.dismissTour().catch(() => {}); await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`); }

  // --- 1. the party and the purses.
  await partyUp(ctx, a, [[b, 'str-b']]);
  const goldA0 = await purse(ctx, a), goldB0 = await purse(ctx, b);
  const cell0 = await cellOf(a), poseA0 = await poseOf(a), poseB0 = await poseOf(b), cellB0 = await cellOf(b);
  const followSeq0 = Number((await mirror(b, 'partyFollow')).seq || 0);
  const socialSeq0 = String(await b.eval('window.omw.state.openSocial||""'));
  // The purse is on the SERVER's copy of each pack before anyone pays out of it: since OT3-450
  // (bb819faa) the member's fare is charged off the server's copy (Trades.charge), and a give:
  // grant is credited there only by the client's acquisition report through the outbox
  // (OT3-522). A member the server thinks broke is refused cannot_afford and stays behind.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
  }

  // --- 2. the leader takes the strider: a real click down the destination list (s181).
  let travelled = false;
  for (let attempt = 0; attempt < 12 && !travelled; attempt++) {
    if (String(await a.eval('window.omw.state.uiMode||""')) !== 'Travel') {
      await a.cmd(`svc:open:Travel:${CARAVANER}`);
      await a.waitFor(`window.omw.state.uiMode === 'Travel' || window.omw.state.barterGold === 'no-npc'`, 15_000, 'the Travel window never opened on the leader');
      assert.notEqual(await a.eval('window.omw.state.barterGold'), 'no-npc', `no living ${CARAVANER} near the leader`);
      await ctx.sleep(600);
    }
    const at = await a.eval(`(function(){ var c = document.getElementById('canvas'), r = c.getBoundingClientRect();
      var sx = r.width / c.width, sy = r.height / c.height;
      var top = (c.height - 250) / 2, y = top + 40 + ${attempt} * 5;
      return { x: r.left + (c.width / 2) * sx, y: r.top + y * sy }; })()`);
    await a.eval(`document.getElementById('canvas').focus()`);
    await a.clickAt(at.x, at.y);
    await ctx.sleep(2_500);
    const p = await poseOf(a);
    if ((await cellOf(a)) !== cell0 || (p && dist(p, poseA0) > 4096)) travelled = true;
  }
  assert.ok(travelled, 'no click on the destination list took the strider (the leader never left Seyda Neen)');
  const cellA1 = await cellOf(a);
  const fareA = goldA0 - await countUntil(ctx, a, GOLD, (n) => n < goldA0, 10_000);
  ctx.log(`the leader travelled ${cell0} -> ${cellA1} for ${fareA} gold`);
  assert.ok(fareA > 0, "the leader's fare did not leave the leader's pack");

  // --- 3. the member is asked, by a toast.
  await b.waitFor(`Number(JSON.parse(window.omw.state.partyFollow||'{}').seq||0) > ${followSeq0}`, STEP,
    `B was never asked to follow (no PartyFollowPrompt): the leader's client did not report the trip (travel watch), or B's cell ${cellB0} is not near ${cell0}`);
  const ask = await mirror(b, 'partyFollow');
  ctx.log(`B's prompt: ${JSON.stringify(ask)}`);
  assert.equal(ask.name, nameA, `the prompt names "${ask.name}", not the leader ${nameA}`);
  assert.equal(Number(ask.fare), fareA, `the prompt quotes a fare of ${ask.fare}; the leader paid ${fareA}`);
  await b.waitFor(`!!window.__omwPrompt && /follow/i.test(String(window.__omwPrompt.text||''))`, 10_000, 'the page showed no follow toast on B (window.__omwPrompt)');
  assert.equal(await b.eval(`document.getElementById('omw-social').classList.contains('show')`), false, 'the follow prompt opened the Social panel over the game (it must be a toast)');
  assert.equal(String(await b.eval('window.omw.state.openSocial||""')), socialSeq0, 'the follow prompt asked the engine to open Social');
  assert.equal(await cellOf(b), cellB0, 'B was moved before answering');

  // --- 4. B says yes.
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cellA1)}`, LONG,
    `B did not arrive in the leader's cell ${cellA1} after saying yes (socialResult: ${await b.eval('String(window.omw.state.socialResult||"")')})`);
  const goldB1 = await countUntil(ctx, b, GOLD, (n) => n === goldB0 - fareA, 10_000);
  assert.equal(goldB0 - goldB1, fareA, `B paid ${goldB0 - goldB1} gold for the trip; the fare is ${fareA}`);
  const [pa, pb] = [await poseOf(a), await poseOf(b)];
  assert.ok(dist(pa, pb) < 600, `B arrived ${Math.round(dist(pa, pb))} u from the leader`);
  assert.ok(dist(pb, poseB0) > 4096, 'B is still where it stood before the trip');
  ctx.log(`B followed for ${fareA} gold and stands ${Math.round(dist(pa, pb))} u from the leader`);

  // --- 5. it sticks.
  await ctx.sleep(8_000);
  for (const [c, who] of [[a, 'the leader'], [b, 'the member']]) {
    assert.equal(await cellOf(c), cellA1, `${who} was pulled back out of ${cellA1} after the paid trip`);
    assert.ok(await c.eval(partySizeExpr(2)), `${who} lost the party on the trip`);
  }

  // --- 6. the offer is spent.
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyFollow'`, STEP, 'a second yes got no answer at all (it must be refused out loud)');
  const again = JSON.parse(await b.eval('window.omw.state.socialResult'));
  assert.equal(again.ok, false, `a spent travel offer was honoured twice: ${JSON.stringify(again)}`);
  assert.equal(again.detail, 'no_request', `the refusal of a spent offer reads "${again.detail}"`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(b, GOLD), goldB1, 'the refused second yes cost a second fare');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the leader took the strider, the member was asked by a toast, followed, paid their own fare, and both stayed; the spent offer was refused cleanly');
}
