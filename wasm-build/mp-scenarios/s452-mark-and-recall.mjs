// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s452: MARK AND RECALL, CAST FOR REAL. Ticket OT3-439 ("Mark/Recall"). s122 snaps far and
// proves a teleport sticks, but its teleport is the snapto: hook. The spells are the player's
// own way: Mark records where you stand, Recall (an effect of the same engine) puts you back,
// across cells, and a Recall must not be read by the server as a speed hack or dragged back by
// the peer's avatar. Both spells are retail ids ("mark", "recall", Mysticism).
//
// What it proves:
//   1. A casts Mark with the real use key in the spell stance (prepareCast: learned, selected,
//      Mysticism 100, a funded pool) beside Seyda Neen's start, cell -2,-9.
//   2. A is then moved two cells north (-2,-7, the s122 spot) and casts Recall: A ends within
//      400 u of the marked spot in cell -2,-9 (the cast, not the hook, moved them).
//   3. The teleport sticks: 15 s later A is still there (no drag back to -2,-7 by the avatar
//      or the position hold), the peer-reported bars still flow, and the server logged no
//      refusal, rubber-band or kick for A.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the Mark/Recall effects need no extra server permission (recall is a teleport by the
//     client's own world, like a door), and the server's movement check allows the jump.
//   - the cast takes within a few presses (castAt-style retries, like s148).
//   - the cell mirror reads -2,-9 for the mark spot and -2,-7 for the far spot.
// RETAIL DATA + the sim peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { prepareCast } from './_spell.mjs';
import { RETAIL, SEYDA } from './_phase.mjs';
import { STEP, cellOf, dist, poseOf, srvMatching } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const FAR = { x: -12500, y: -53100, z: 512 }, FAR_CELL = '-2,-7';

// OT3-627: THE REFILL MUST LAND BEFORE THE PRESS. identity.lua claims the bar's NET change per
// frame. setmp: and press: in one command batch (a 0.27 fps lane runs both in one frame) put the
// +18 top-up and the cast's -18 into the same measurement: net 0, no claim, and the server saw a
// cast with no magicka spent (sweep 4: combat.cast_implausible kind=unpaid for the one Recall that
// teleported). So wait until the peer reports the pool full (the top-up was its own claim), then
// press. Already full: there is no top-up to cancel the cost, and this returns at once.
async function refill(ctx, c) {
  const pool = c.mpPool || 100;
  await c.cmd('setmp:' + pool);
  await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${pool - 1}`, 30_000, 'the magicka top-up reached the peer')
    .catch(async () => ctx.log(`refill: the peer still reports ${await c.eval('window.omw.state.selfMagicka')} (pool ${pool}); pressing anyway`));
}

async function pressUntil(ctx, c, ok, what, tries = 5) {
  for (let i = 0; i < tries; i++) {
    await refill(ctx, c);
    await c.cmd('press:500');
    await ctx.sleep(2_500);
    if (await ok()) return;
  }
  throw new Error(`${c.name}: ${what} did not happen after ${tries} presses`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('markrecall', '', BOOT);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the bars (driving)');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP * 4, 'settled');
  const homeCell = await cellOf(a);
  assert.equal(homeCell, SEYDA, `A did not start in ${SEYDA} (cell "${homeCell}")`);

  // --- 1. Mark, here.
  await prepareCast(a, ctx, 'mark', 'mysticism');
  const mark = await poseOf(a);
  await pressUntil(ctx, a, async () => {
    // The only observable of a cast Mark on this engine is the cost: the pool fell.
    const m = String(await a.eval('window.omw.state.selfMagicka||""')).split('/');
    return Number(m[0]) < (a.mpPool || 100) - 5;
  }, 'the Mark cast (magicka was never spent)');
  ctx.log(`marked at ${Math.round(mark.x)},${Math.round(mark.y)} in ${homeCell}`);

  // --- 2. far away, then Recall.
  await a.cmd(`snapto:${FAR.x},${FAR.y},${FAR.z}`);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(FAR_CELL)}`, 60_000, `A stands in ${FAR_CELL}`);
  await ctx.sleep(3_000);
  await a.cmd('learnspell:recall'); // selects it
  await a.cmd('stance:spell');
  await a.waitFor('window.omw.state.stance === "spell"', 10_000, 'the spell stance is up');
  const errsBefore = srvMatching(ctx, /refus|rubber|kick|implausible|anomal/i).length;
  await pressUntil(ctx, a, async () => (await cellOf(a)) === homeCell, 'the Recall cast (A is still away from the marked cell)', 6);
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${Math.round(mark.x)}),p.y-(${Math.round(mark.y)}))<400;})()`, 40_000, 'A is back at the marked spot')
    .catch(async (e) => { throw new Error(`${e.message}\nnow in "${await cellOf(a)}" at ${JSON.stringify(await poseOf(a))}, marked ${JSON.stringify(mark)}`); });
  const landed = await poseOf(a);
  ctx.log(`recalled to ${Math.round(landed.x)},${Math.round(landed.y)} (${Math.round(dist(landed, mark))} u from the mark)`);

  // --- 3. it sticks, and the server is quiet.
  const seen = new Set();
  for (const until = Date.now() + 15_000; Date.now() < until;) { seen.add(await cellOf(a)); await ctx.sleep(250); }
  assert.deepEqual([...seen], [homeCell], `the Recall was undone: cells seen ${[...seen].join(', ')}`);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 20_000, 'the bars still flow after the Recall');
  const noise = srvMatching(ctx, /refus|rubber|kick|implausible|anomal/i).slice(errsBefore);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to the Recall: ${JSON.stringify(noise).slice(0, 600)}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: Mark then Recall, cast with the real use key, brought the player back across cells, it stuck, and the server raised nothing');
}
