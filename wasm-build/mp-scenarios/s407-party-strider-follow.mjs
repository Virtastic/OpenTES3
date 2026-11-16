// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s407: THE PARTY TAKES THE SILT STRIDER (OT3-434, OT3-79; the audit's missing scenario 8,
// finding PJ7; package N03). s181 sends ONE player through the Travel window. What a party does
// had no scenario at all: the leader travels, the server offers every member standing there to
// follow on their own fare, and since 6c082b54 that offer is a TOAST that never takes the screen
// (it used to open the Social panel: mouse and movement gone mid-fight).
//
// Three characters in one party at Seyda Neen's strider: A leads, B follows, C misses the prompt.
// PROVES:
//   1. A opens the caravaner's Travel window and a REAL mouse click takes the trip (s181's path):
//      A is in another cell and the fare left A's pack.
//   2. B and C each get the offer (partyFollow mirror: leader, fare) AS A TOAST: the page's
//      prompt is up (window.__omwPrompt, #omwPrompt.show), the Social panel did NOT open and no
//      UI mode was pushed (uiMode stays none: nothing took the mouse).
//   3. B answers yes (the command the panel's "follow" button sends): B pays THE SAME FARE out
//      of B's own purse, lands in A's cell near A, and is still there 8 s later (the server does
//      not pull a follower back).
//   4. THE MISSED PROMPT: C does nothing. The toast goes away by itself, still without opening
//      anything. After the server's offer has expired (FOLLOW_TTL_MS, 60 s) C's late "follow" is
//      refused out loud (SocialResult PartyFollow ok=false no_request), C has not moved, C's purse
//      is untouched, and C is still in the party.
//
// THE ORDER THE ENGINE REPORTS A TRIP IN (OT3-667, release sweep 5): the click moves the player
// during the input update, and player.lua's onFrame runs before the engine refreshes the
// player's cell for Lua, so the leader's client sends PlayerCellChange(the OLD cell key, the new
// position), then PartyTravel, then PlayerCellChange(the new cell) a frame later (server log:
// player.cell_change -2,-9 then -3,-3, 110 ms apart). The server keeps a PartyTravel that names
// the cell the leader still stands in for that cell change (social.ts partyTravel); after
// OT3-579 it dropped it, and step 2 timed out. server/test/partytravel-honest.test.ts sends the
// same order over a socket under production rules.
// EXPECTED IN THE SERVER LOG: world.merchant_gold_refused why=not_talking for the leader's fare.
// svc:open opens the Travel window with NO conversation, and the travel NPC's purse rises only
// for its talker ([economy] merchantGoldCheck = enforce). A real player opens Travel from the
// dialogue window and holds the conversation; the fare is then accepted (same test). The
// refusal touches the NPC's purse only: the leader's own fare has left the pack either way.
//
// HOOKS: svc:open:Travel:<npc> opens the real Travel window (the click on it is real input);
// B's and C's answers are sent as the page command the Social card's buttons send
// (social:PartyFollow:<acct>), not by clicking the card: opening Social with O and clicking the
// card is s99's ground and would add a DOM selector this scenario cannot verify without a run.
//
// SERVER CONFIG: harness defaults. No sim peer (travel, party and the purse are the server's and
// the clients'; s181 runs the same way).
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - s181's click sweep still lands on a destination row at the default 640x360 window;
//   - the leader's client reports the trip (player.lua travelWatch -> PartyTravel) with the fare
//     it paid: if the gold leaves the pack after the cell change is seen, the fare offered is 0
//     and step 3's "same fare" assertion fails -- that would be a product fault (members ride
//     free), not a scenario fault;
//   - both members stand in the leader's departure cell at the moment of travel (all three spawn
//     at the same point in -2,-9);
//   - the toast needs the page's `ready` (chargen done), true for ?start= boots once joined;
//   - a follower teleported across the map with no peer running is not refused as a far jump
//     (social.ts marks it: lastDoorAt).
// RETAIL DATA REQUIRED (the caravaner is Morrowind.esm's).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, partyUp } from './_phase.mjs';
import { cellOf, countOf, poseOf, uiModeOf, withEvidence } from './_dayone.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000; // three retail clients and a 60 s offer that must expire

const CARAVANER = 'darvame hleran'; // Seyda Neen's silt strider
const PURSE = 200;
const GOLD = 'gold_001';
const FOLLOW_TTL_MS = 60_000; // core/social.ts
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

const followOf = async (c) => { try { return JSON.parse(await c.eval('window.omw.state.partyFollow||"null"')); } catch { return null; } };
const toastUp = "(!!window.__omwPrompt && /follow/i.test(String(window.__omwPrompt.text||'')) && !!document.getElementById('omwPrompt') && document.getElementById('omwPrompt').classList.contains('show'))";
const socialShown = "(function(){ var s = document.getElementById('omw-social'); return !!s && s.classList.contains('show'); })()";

async function fillPurse(ctx, c) {
  // One frame drains the whole queue, so send them together (s181).
  await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
  let gold = 0;
  for (let i = 0; i < 30 && gold < PURSE; i++) { gold = await countOf(c, GOLD); if (gold < PURSE) await ctx.sleep(500); }
  assert.ok(gold >= PURSE, `${c.name}'s purse never arrived (${gold} gold after give:gold_001 x ${PURSE})`);
  // ...and on the SERVER's copy of the pack: since OT3-450 (bb819faa) a member's fare is charged
  // there (Trades.charge), and a give: grant is credited only by the client's acquisition report
  // through the outbox (OT3-522); a purse the server never saw is refused cannot_afford.
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
  return gold;
}

// The Travel window and a real click down its destination list (s181, unchanged in substance).
async function takeStrider(ctx, a, cell0, pose0) {
  for (let attempt = 0; attempt < 12; attempt++) {
    if ((await uiModeOf(a)) !== 'Travel') {
      await a.cmd(`svc:open:Travel:${CARAVANER}`);
      await a.waitFor(`window.omw.state.uiMode === 'Travel' || window.omw.state.barterGold === 'no-npc'`, 15_000, 'the Travel window opened on the caravaner');
      assert.notEqual(await a.eval('window.omw.state.barterGold'), 'no-npc', `no living "${CARAVANER}" near the leader`);
      await ctx.sleep(600);
    }
    const at = await a.eval(`(function(){ var c = document.getElementById('canvas'), r = c.getBoundingClientRect();
      var sx = r.width / c.width, sy = r.height / c.height;
      var top = (c.height - 250) / 2, y = top + 40 + ${attempt} * 5;
      return { x: r.left + (c.width / 2) * sx, y: r.top + y * sy }; })()`);
    await a.eval(`document.getElementById('canvas').focus()`);
    await a.clickAt(at.x, at.y);
    await ctx.sleep(2500);
    const cell = await cellOf(a);
    const pose = await poseOf(a);
    if (cell !== cell0 || (pose && dist(pose, pose0) > 4096)) return true;
    ctx.log(`  click ${attempt} at y=${Math.round(at.y)}: no trip (uiMode=${await uiModeOf(a)})`);
  }
  return false;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('str-lead', '', BOOT);
  const b = await ctx.launchClient('str-follow', '', BOOT);
  const c = await ctx.launchClient('str-missed', '', BOOT);
  const all = [a, b, c];
  for (const x of all) await x.dismissTour().catch(() => {}); // the first-join tour sits over the canvas and takes every click
  const gold0 = {};
  for (const x of all) gold0[x.name] = await fillPurse(ctx, x);
  await partyUp(ctx, a, [[b, 'str-follow'], [c, 'str-missed']]);
  const cell0 = await cellOf(a);
  const pose0 = await poseOf(a);
  for (const x of [b, c]) assert.equal(await cellOf(x), cell0, `${x.name} is not in the leader's cell before the trip (${await cellOf(x)} vs ${cell0})`);
  const seq0 = { [b.name]: (await followOf(b))?.seq ?? 0, [c.name]: (await followOf(c))?.seq ?? 0 };
  ctx.log(`before: all three in ${cell0}, purses ${JSON.stringify(gold0)}`);

  // --- 1. the leader takes the strider.
  const travelled = await takeStrider(ctx, a, cell0, pose0);
  assert.ok(travelled, 'no click on the destination list took the strider (s181 covers the window itself)');
  const tPrompt = Date.now();

  // --- 2. the offer reaches both members as a toast, and takes nothing.
  const offers = {};
  await withEvidence(ctx, all, /party\.|social\.|conn\.(cell_change_refused|far_travel_flood)|player\.cell_change/, async () => {
    for (const x of [b, c]) {
      await x.waitFor(`(function(){ try { var f = JSON.parse(window.omw.state.partyFollow||"null"); return !!f && f.seq > ${Number(seq0[x.name])} && !!f.acct; } catch (e) { return false; } })()`,
        STEP, `${x.name} was offered to follow the leader's trip (partyFollow mirror: the leader's client reported PartyTravel and the member stood in the departure cell)`);
      offers[x.name] = await followOf(x);
      await x.waitFor(toastUp, 10_000, `${x.name} sees the follow offer as a toast (window.__omwPrompt, #omwPrompt.show)`)
        .catch(async (e) => { throw new Error(`${e.message}\n${x.name}: __omwPrompt=${await x.eval('JSON.stringify(window.__omwPrompt||null)')} social shown=${await x.eval(socialShown)} uiMode=${await uiModeOf(x)}`); });
      assert.equal(await x.eval(socialShown), false, `${x.name}: the follow offer opened the Social panel (it must be a toast: 6c082b54)`);
      assert.equal(await uiModeOf(x), 'none', `${x.name}: the follow offer pushed a UI mode (the mouse and movement were taken)`);
    }
  });
  ctx.log(`offers: ${JSON.stringify(offers)}`);

  // The leader arrived and stays; the fare left the pack.
  await ctx.sleep(8_000);
  const cellA = await cellOf(a);
  const poseA = await poseOf(a);
  assert.notEqual(cellA, cell0, 'the leader\'s trip was undone: back in the departure cell');
  const fareA = gold0[a.name] - await countOf(a, GOLD);
  assert.ok(fareA > 0, `the leader paid no fare (${fareA})`);
  ctx.log(`leader in ${cellA}, fare ${fareA}`);

  // --- 3. B says yes, pays the same fare, arrives beside the leader and stays.
  const offerB = offers[b.name];
  assert.equal(Number(offerB.fare), fareA, `the fare offered to B (${offerB.fare}) is not the fare the leader paid (${fareA}): members would ride for a different price`);
  await withEvidence(ctx, all, /party\.|conn\.(cell_change_refused|far_travel_flood|move_refused|move_implausible)|player\.cell_change/, async () => {
    await b.eval("window.omw.state.socialResult = ''; 'cleared'");
    await b.cmd(`social:PartyFollow:${offerB.acct}`);
    await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cellA)}`, 60_000, `B followed into the leader's cell (${cellA})`)
      .catch(async (e) => { throw new Error(`${e.message}\nB: cell=${await cellOf(b)} socialResult=${await b.eval('window.omw.state.socialResult||"(none)"')} gold=${await countOf(b, GOLD).catch(() => '?')}`); });
    await ctx.sleep(8_000); // the server has had its say (a refused far jump snaps back)
    assert.equal(await cellOf(b), cellA, 'B was pulled back after following the leader');
    const [pb, pa] = [await poseOf(b), await poseOf(a)];
    assert.ok(dist(pb, pa) < 1500, `B arrived ${Math.round(dist(pb, pa))} u from the leader`);
    const paidB = gold0[b.name] - await countOf(b, GOLD);
    assert.equal(paidB, fareA, `B paid ${paidB} for the trip; the leader paid ${fareA}`);
    assert.equal(gold0[a.name] - await countOf(a, GOLD), fareA, 'the leader was charged again when B followed');
  });
  ctx.log('ok: B followed on B\'s own fare and stands beside the leader');

  // --- 4. C missed it.
  await c.waitFor('!window.__omwPrompt', 40_000, 'C\'s unanswered toast went away by itself (PROMPT_TTL_MS 25 s)');
  assert.equal(await c.eval(socialShown), false, 'C\'s expiring toast opened the Social panel');
  assert.equal(await uiModeOf(c), 'none', 'C was left in a UI mode by a prompt C never answered');
  // The server's offer must have expired: this wait IS the thing under test (a fixed TTL).
  const left = tPrompt + FOLLOW_TTL_MS + 5_000 - Date.now();
  if (left > 0) { ctx.log(`waiting ${Math.ceil(left / 1000)} s for the server's follow offer to expire`); await ctx.sleep(left); }
  await c.eval("window.omw.state.socialResult = ''; 'cleared'");
  await c.cmd(`social:PartyFollow:${offers[c.name].acct}`);
  await c.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyFollow'`, STEP, 'C\'s late answer was answered (a refusal is never silent)');
  const late = JSON.parse(await c.eval('window.omw.state.socialResult'));
  assert.equal(late.ok, false, `C followed ${Math.round((Date.now() - tPrompt) / 1000)} s after the offer: it never expired (${JSON.stringify(late)})`);
  assert.equal(late.detail, 'no_request', `the late answer was refused for another reason: ${JSON.stringify(late)}`);
  await ctx.sleep(4_000);
  assert.equal(await cellOf(c), cell0, 'C moved although the offer had expired');
  assert.equal(await countOf(c, GOLD), gold0[c.name], 'C was charged a fare for a trip C did not take');
  assert.equal((JSON.parse(await c.eval("window.omw.state.party||'{}'")).members || []).length, 3, 'missing the prompt dropped C from the party');

  const errs = all.flatMap((x) => x.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the leader took the strider, one member followed on their own fare from a toast, one missed it and was refused cleanly afterwards');
}
