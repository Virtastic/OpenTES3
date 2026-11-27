// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s465: A PARTY SAILS TO SOLSTHEIM. Ticket OT3-439 ("Solstheim trip by boat from Khuul as a
// party", journey #19). s456 sends two strangers across one by one; s435/s407 prove the party
// follow on a silt strider, inside Morrowind.esm. Nothing ran the party follow across the water:
// the leader's trip is a Travel-window teleport of ~105 000 units into cells of ANOTHER content
// file (Bloodmoon.esm, Fort Frostmoth -22,16/-22,17), and the member's follow is the server's own
// teleport (PartyFollowGo) to the leader's landing, with the member's fare taken off the server's
// copy of the member's pack (OT3-450, Trades.charge).
//
// What it proves (A leads, B is the member; both start in Khuul, Nelmyne Andules's Shack, as s456):
//   1. A and B walk out into Khuul (-9,17) with 300 gold each (on the server's record before
//      anyone pays: outbox drained), and party up (s198's handshake).
//   2. A talks to S'virr and takes the boat through the Travel window (the quest bot's row 1,
//      s456): A lands within 4000 u of the Fort Frostmoth dock, far from Khuul, and A's fare left
//      A's pack. B has not moved and paid nothing yet.
//   3. B is ASKED: the partyFollow mirror names A and quotes A's own fare (the leader's travel
//      watch, player.lua: the Travel window opened FROM the dialogue arms it too).
//   4. B says yes (social:PartyFollow, what the Social card's button sends): B lands in A's cell
//      within 600 u of A on the island, and exactly A's fare left B's pack.
//   5. Both are still on the island 10 s later (no pull back), still a party of two, and B's
//      puppet of A is drawn beside B. The offer is spent: a second yes is refused (no_request)
//      and costs nothing. No server rubber-band/kick/teleport refusal, no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a follow prompt reaches a member standing in the cell the leader sailed FROM (social.ts
//     partyTravel keeps the cell the leader still stands in for its cell change, OT3-667);
//   - the follow lands on open ground beside the leader at the dock (the server's landing is the
//     leader's reported position);
//   - S'virr's first Travel row is Fort Frostmoth (s456 PASS).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, acctName, partyUp } from './_phase.mjs';
import { GOLD, LONG, STEP, cellOf, countOf, countUntil, dist, give, mirror, partySizeExpr, poseOf, srvMatching } from './_journey.mjs';
import { closeAll, goodbye, openService, talkTo, travelTo } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = '-9,17', SHACK = "Khuul, Nelmyne Andules's Shack", SVIRR = "s'virr";
const DOCK = { x: -174024, y: 136824, z: 458 };
const PURSE = 300;
const NOISE = /rubber|kick|teleport.*refus/i;

/** Out of the shack into Khuul by its one load door (s456). */
async function walkOut(ctx, c) {
  for (let i = 0; i < 3; i++) {
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await c.cmd('door:enter');
    if (await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(START)}`, 40_000, 'out').then(() => true, () => false)) return;
    ctx.log(`  ${c.name}: door:enter try ${i + 1} did not reach ${START} (doorEnter="${await c.eval('String(window.omw.state.doorEnter||"")')}", cell="${await cellOf(c)}")`);
  }
  throw new Error(`${c.name}: could not walk out of ${SHACK} into Khuul (${START}); cell is "${await cellOf(c)}"`);
}

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHACK };
  const a = await ctx.launchClient('pboat-a', '', boot);
  const b = await ctx.launchClient('pboat-b', '', boot);
  const nameA = acctName(ctx, 'pboat-a');
  const noise0 = srvMatching(ctx, NOISE).length;

  // --- 1. Khuul, the purses, the party.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await walkOut(ctx, c);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SVIRR)}]`, 180_000, `${c.name} sees ${SVIRR} in Khuul (cell "${await cellOf(c)}")`);
    await give(ctx, c, GOLD, PURSE);
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
  }
  await ctx.sleep(2_000); // the inventory declaration lag
  await partyUp(ctx, a, [[b, 'pboat-b']]);
  const goldA0 = await countOf(a, GOLD), goldB0 = await countOf(b, GOLD);
  const startA = await poseOf(a), poseB0 = await poseOf(b);
  const followSeq0 = Number((await mirror(b, 'partyFollow')).seq || 0);

  // --- 2. the leader sails.
  await talkTo(ctx, a, SVIRR, { side: 0 });
  await openService(a, 'Travel');
  await travelTo(a, '1');
  await goodbye(a).catch(() => {});
  await closeAll(a);
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(START)}`, LONG, `A never left ${START} by boat`);
  await ctx.sleep(3_000);
  const landA = await poseOf(a), cellA1 = await cellOf(a);
  assert.ok(dist(landA, DOCK) < 4000, `A is ${Math.round(dist(landA, DOCK))} u from the Fort Frostmoth dock (cell "${cellA1}")`);
  assert.ok(dist(landA, startA) > 50_000, 'A did not cross the water');
  const fareA = goldA0 - await countUntil(ctx, a, GOLD, (n) => n < goldA0, 10_000);
  assert.ok(fareA > 0, "A's fare did not leave A's pack");
  assert.equal(await cellOf(b), START, 'B was moved by the leader\'s trip before answering');
  assert.equal(await countOf(b, GOLD), goldB0, "B paid for the leader's boat");
  ctx.log(`ok: the leader sailed ${START} -> ${cellA1} for ${fareA} gold`);

  // --- 3. the member is asked.
  await b.waitFor(`Number(JSON.parse(window.omw.state.partyFollow||'{}').seq||0) > ${followSeq0}`, STEP,
    `B was never asked to follow the leader's boat (no PartyFollowPrompt): the leader's travel watch did not report the dialogue's Travel window, or the server dropped the PartyTravel`);
  const ask = await mirror(b, 'partyFollow');
  ctx.log(`B's prompt: ${JSON.stringify(ask)}`);
  assert.equal(ask.name, nameA, `the prompt names "${ask.name}", not the leader ${nameA}`);
  assert.equal(Number(ask.fare), fareA, `the prompt quotes a fare of ${ask.fare}; the leader paid ${fareA}`);

  // --- 4. B follows across the water.
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cellA1)}`, LONG,
    `B did not arrive in the leader's cell ${cellA1} after saying yes (socialResult: ${await b.eval('String(window.omw.state.socialResult||"")')}, cell "${await cellOf(b)}")`);
  const goldB1 = await countUntil(ctx, b, GOLD, (n) => n === goldB0 - fareA, 10_000);
  assert.equal(goldB0 - goldB1, fareA, `B paid ${goldB0 - goldB1} gold for the follow; the fare is ${fareA}`);
  const [pa, pb] = [await poseOf(a), await poseOf(b)];
  assert.ok(dist(pa, pb) < 600, `B arrived ${Math.round(dist(pa, pb))} u from the leader`);
  assert.ok(dist(pb, poseB0) > 50_000, 'B did not cross the water');

  // --- 5. it sticks; the offer is spent.
  await ctx.sleep(10_000);
  for (const [c, who] of [[a, 'the leader'], [b, 'the member']]) {
    assert.ok(dist(await poseOf(c), DOCK) < 4000, `${who} was pulled back off the island (cell "${await cellOf(c)}")`);
    assert.ok(await c.eval(partySizeExpr(2)), `${who} lost the party on the crossing`);
  }
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined`, 120_000, 'B draws the leader on the island');
  const seen = JSON.parse(await b.eval(`JSON.stringify(${row})`));
  assert.ok(dist(seen, await poseOf(b)) < 3000, `B's puppet of the leader is ${Math.round(dist(seen, await poseOf(b)))} u from B`);
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyFollow'`, STEP, 'a second yes got no answer at all (it must be refused out loud)');
  const again = JSON.parse(await b.eval('window.omw.state.socialResult'));
  assert.equal(again.ok, false, `a spent travel offer was honoured twice: ${JSON.stringify(again)}`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(b, GOLD), goldB1, 'the refused second yes cost a second fare');
  const noise = srvMatching(ctx, NOISE).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the crossing: ${JSON.stringify(noise).slice(0, 500)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the party leader took the Khuul boat, the member was asked, followed across the water to Fort Frostmoth on their own fare, and both stayed on the island as a party');
}
