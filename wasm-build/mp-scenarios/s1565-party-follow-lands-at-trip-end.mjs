// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1565: A TRIP FOLLOWED IS THAT TRIP (OT3-1063 finding 151, OT3-1622). The party follow offer
// lasts 60 s (FOLLOW_TTL_MS). Before 02da020e3 a yes sent the member to the leader's LIVE spot, so a
// leader who had gone on (through a door into a house locked in the member's world, a second trip,
// a Recall) pulled the member along for the first fare. Now the member lands where the trip ended
// once the leader has left that cell.
//   1. A (leader) and B party up in Seyda Neen, each with 200 gold (s435's purse).
//   2. A takes the silt strider with a real click on the Travel list (s435's scan). The landing
//      (cell and pose) is recorded.
//   3. B is asked to follow (PartyFollowPrompt names A and A's fare). B does not answer yet.
//   4. A walks through the nearest load door (door:enter, the key press a player makes) and is
//      in another cell. The server has A's cell change (A's pose mirror reads the new cell).
//   5. B says yes inside the 60 s: B lands in the trip's cell, within 600 u of A's landing, NOT in
//      the cell A walked into, and pays exactly A's fare.
//   6. B stays there 8 s (the server does not pull B on to A).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the strider click scan hits a destination (s435); the
// strider port has a load door within its 3x3 exterior cells (door:enter's scan) and no lock on it;
// steps 2-5 fit in the 60 s offer (the door walk is one frame plus the cell load; the scenario
// asserts the time left before B answers).
// RETAIL DATA + TEST_HOOKS engine. Server only for the fix (no rebake). No sim peer needed.
// Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, partyUp } from './_phase.mjs';
import { GOLD, STEP, LONG, cellOf, countOf, countUntil, dist, mirror, poseOf } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 8 * 60_000;
export const CARAVANER = 'darvame hleran'; // Seyda Neen's silt strider
export const PURSE = 200;
export const FOLLOW_TTL_MS = 60_000; // server/src/core/social.ts
export const NEAR = 600;

/** The verdict on where B landed: null when B is at the trip's end, else why not. */
export function landedAtTrip(trip, next, cellB, poseB) {
  const eq = (x, y) => String(x).toLowerCase() === String(y).toLowerCase();
  if (eq(cellB, next)) return `B landed in ${next}, where A went AFTER the trip (finding 151: the follow used A's live spot)`;
  if (!eq(cellB, trip.cell)) return `B landed in ${cellB}, not the trip's cell ${trip.cell}`;
  if (!poseB) return 'B has no pose';
  const d = dist(poseB, trip.pose);
  if (d >= NEAR) return `B landed ${Math.round(d)} u from the trip's landing (limit ${NEAR})`;
  return null;
}

async function purse(ctx, c) {
  const had = await countOf(c, GOLD);
  await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
  const now = await countUntil(ctx, c, GOLD, (n) => n >= had + PURSE, 20_000);
  assert.ok(now >= had + PURSE, `${c.name}: the ${PURSE} gold purse did not arrive (${had} -> ${now})`);
  return now;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('ft-a', '', BOOT);
  const b = await ctx.launchClient('ft-b', '', BOOT);
  const nameA = acctName(ctx, 'ft-a');
  for (const c of [a, b]) { await c.dismissTour().catch(() => {}); await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`); }

  // --- 1. the party and the purses.
  await partyUp(ctx, a, [[b, 'ft-b']]);
  const goldA0 = await purse(ctx, a), goldB0 = await purse(ctx, b);
  const cell0 = await cellOf(a), poseA0 = await poseOf(a);
  const followSeq0 = Number((await mirror(b, 'partyFollow')).seq || 0);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
  }

  // --- 2. A takes the strider (s435's click scan).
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
  const trip = { cell: await cellOf(a), pose: await poseOf(a) };
  const fareA = goldA0 - await countUntil(ctx, a, GOLD, (n) => n < goldA0, 10_000);
  assert.ok(fareA > 0, "the leader's fare did not leave the leader's pack");
  ctx.log(`ok 2: A took the strider ${cell0} -> ${trip.cell} for ${fareA} gold, landing ${JSON.stringify(trip.pose)}`);

  // --- 3. B is asked, and waits.
  await b.waitFor(`Number(JSON.parse(window.omw.state.partyFollow||'{}').seq||0) > ${followSeq0}`, STEP,
    'B was never asked to follow (no PartyFollowPrompt)');
  const askedAt = Date.now();
  const ask = await mirror(b, 'partyFollow');
  assert.equal(ask.name, nameA, `the prompt names "${ask.name}", not the leader ${nameA}`);
  assert.equal(Number(ask.fare), fareA, `the prompt quotes ${ask.fare}; the leader paid ${fareA}`);
  ctx.log('ok 3: B was asked to follow and has not answered');

  // --- 4. A goes on, through a door.
  await a.eval('window.omw.state.doorEnter = ""; 1');
  await a.cmd('door:enter');
  await a.waitFor('String(window.omw.state.doorEnter||"") !== ""', STEP, 'A: door:enter never ran');
  const door = String(await a.eval('window.omw.state.doorEnter'));
  assert.notEqual(door, 'none', `A: no load door within the 3x3 cells around the strider landing in ${trip.cell}`);
  await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(trip.cell.toLowerCase())}`, 30_000, `A never left ${trip.cell} through ${door}`);
  const next = await cellOf(a);
  // The server must have A's cell change before B answers: give the pose report a beat.
  await ctx.sleep(3_000);
  ctx.log(`ok 4: A went on through ${door} into ${next}`);

  // --- 5. B says yes inside the offer.
  const left = FOLLOW_TTL_MS - (Date.now() - askedAt);
  assert.ok(left > 5_000, `only ${left} ms of the follow offer were left after A's door walk (the run is too slow to test finding 151)`);
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`(function(){var c=String(window.omw.state.cell||"").toLowerCase(); return c===${JSON.stringify(trip.cell.toLowerCase())} || c===${JSON.stringify(next.toLowerCase())};})()`, LONG,
    `B moved to neither the trip's cell nor A's new cell after saying yes (socialResult: ${await b.eval('String(window.omw.state.socialResult||"")')})`);
  await ctx.sleep(2_000);
  const why = landedAtTrip(trip, next, await cellOf(b), await poseOf(b));
  assert.equal(why, null, why ?? '');
  const goldB1 = await countUntil(ctx, b, GOLD, (n) => n === goldB0 - fareA, 10_000);
  assert.equal(goldB0 - goldB1, fareA, `B paid ${goldB0 - goldB1} gold; the fare is ${fareA}`);
  ctx.log(`ok 5: B landed at the trip's end in ${trip.cell} for ${fareA} gold, not in ${next}`);

  // --- 6. it sticks.
  await ctx.sleep(8_000);
  const why2 = landedAtTrip(trip, next, await cellOf(b), await poseOf(b));
  assert.equal(why2, null, `8 s later: ${why2}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: a follow accepted after the leader went on lands the member where the trip ended, for the trip's fare");
}
