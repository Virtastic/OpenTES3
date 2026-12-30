// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2493: IS THE CARAVANER OF SEYDA NEEN BACK ON HER PLATFORM AFTER SHE HAS COME DOWN FROM IT? (OT3-3826, finding 2901.) S2493_ONLY=290102 plays one part.
//   290101. A talks to her three times, from three sides. WANTED: she turns and stays where she stands. (It guards the turn; her own platform holds on the live release too.)
//   290102. A hits her once from the water below the platform and signs out once she has come down; B watches. WANTED: when A signs in again she stands on her spot, on both pages.
//   290103. She is put into the water by a line of script, the simulator dies and comes back. WANTED: it does not put her into the water again: she stands on her spot, on A's page too.
// RED (update 1 of 25 December): 290103. 290102 is open there. (A's blow makes a copy of her for A alone; only that one comes down, 26 December.)
// NOT JUDGED: she did not come down (290102), the line of script did not move her (290103).
// HOOKED (SEAM): the places, health, the blow, the line of script. RETAIL DATA + managed peer + TEST_HOOKS. About 5 minutes a part, a guess. Unrun at commit time. Pinned to the retail files by server/test/s2493plan.test.ts.
import assert from 'node:assert/strict';
import { rowOf, standingExpr } from './_phase.mjs';
import { LONG, joinFresh } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { restartPeer } from './_peerdown.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, players, runParts, strong, until } from './_parts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  290101: 'she turns to whoever talks to her and stays where she stands',
  290102: 'after a fight below the platform she stands on it again',
  290103: 'a new simulator does not put her back into the water',
};
export const NEEDS = {}, ORDER = [290101, 290102, 290103], EXTRA = [];
export const LIMIT_MS = { 290101: 8 * 60_000, 290102: 12 * 60_000, 290103: 14 * 60_000 };
export const timeoutMs = 36 * 60_000;

export const SHE = 'darvame hleran', CELL = '-2,-9';
export const SPOT = { x: -8604, y: -70205, z: 831 };
/** Three places on the platform beside her; the shallow water south of it. */
export const SIDES = [{ x: -8690, y: -70230, z: 840 }, { x: -8600, y: -70110, z: 840 }, { x: -8530, y: -70230, z: 840 }];
export const BELOW = { x: -8604, y: -70550, z: -40 };
export const NEAR = 60, DOWN = 150, BACK_MS = 120_000;

const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** Does this row of a page have her on her spot? */
export const onSpot = (r) => !!r && flat(r, SPOT) < NEAR && Math.abs(r.z - SPOT.z) < NEAR;
const isBelow = (r) => !!r && SPOT.z - r.z > DOWN;
const at = (r) => (r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z)}` : 'not seen');
const beside = async (ctx, c, p, what) => { await snapTo(ctx, c, p, { within: 90, what }); await c.waitFor(standingExpr(SHE), LONG, `${c.name} sees ${SHE}`); };

async function talk(ctx, P) {
  const { cs: [a] } = await P.setup('one player in Seyda Neen', () => players(ctx, P, 's2493t', CELL, 1));
  await P.setup('on the platform', async () => {
    await beside(ctx, a, SIDES[0], 'the platform');
    if (!(await until(ctx, async () => onSpot(await rowOf(a, SHE)), 20_000))) throw new Unjudged(`she is not on her spot to begin with: ${at(await rowOf(a, SHE))}`);
  });
  for (const [i, side] of SIDES.entries()) {
    await P.setup(`talk ${i + 1}`, async () => {
      await snapTo(ctx, a, side, { within: 90, what: `side ${i + 1}` });
      await ctx.sleep(2_000);
      await a.cmd(`dlg:${SHE}`);
      await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 20_000, 'she listens');
    });
    await ctx.sleep(3_000);
    const r = await rowOf(a, SHE);
    ctx.log(`   talk ${i + 1}: she is at ${at(r)}`);
    await a.cmd('dlg:release');
    assert.ok(onSpot(r), `spoken to from side ${i + 1} she went from ${at(SPOT)} to ${at(r)}`);
    await ctx.sleep(2_000);
  }
}

async function fight(ctx, P) {
  const { cs: [a, b], boot } = await P.setup('two players in Seyda Neen', () => players(ctx, P, 's2493f', CELL, 2));
  await P.setup('A strikes her and waits in the water, B looks on', async () => {
    await strong(ctx, P, [a], 4);
    await beside(ctx, b, SIDES[0], 'the platform');
    await beside(ctx, a, SIDES[2], 'the platform');
    seam(ctx, a, 'one blow by the hitn: hook, then the water below');
    await a.cmd(`hitn:${SHE}:1`);
    await ctx.sleep(1_500);
    await snapTo(ctx, a, BELOW, { within: 200, what: 'the water below' });
  });
  // The blow makes a copy of her for A alone: that one comes down, and for B she stays above.
  let low = null;
  if (!(await until(ctx, async () => { const r = await rowOf(a, SHE); if (isBelow(r)) low = r; return low; }, 90_000))) throw new Unjudged(`she did not come down: ${at(await rowOf(a, SHE))}`);
  ctx.log(`   on A's page she came down, at ${at(low)}; on B's page: ${at(await rowOf(b, SHE))}`);
  P.off(a);
  await a.close();
  const t0 = Date.now(), again = await P.setup('A signs in again', async () => { const c = await joinFresh(ctx, 's2493f-a', boot); P.on(c); return c; });
  const left = Math.max(30_000, BACK_MS - (Date.now() - t0));
  for (const [c, who] of [[again, 'A'], [b, 'B']]) {
    const back = await until(ctx, async () => onSpot(await rowOf(c, SHE)), left, 1_000), r = await rowOf(c, SHE);
    ctx.log(`   ${Math.round((Date.now() - t0) / 1000)} s after the fight, on ${who}'s page: ${at(r)}`);
    assert.ok(back, `after the fight she is at ${at(r)} on ${who}'s page, not on her spot ${at(SPOT)}`);
  }
}

async function again(ctx, P) {
  const { cs: [a] } = await P.setup('one player in Seyda Neen', () => players(ctx, P, 's2493r', CELL, 1));
  await P.setup('she is put into the water', async () => {
    await beside(ctx, a, SIDES[0], 'the platform');
    seam(ctx, a, 'a line of script puts her into the water');
    await a.cmd(`mwscript:${SHE}:Position ${BELOW.x} ${BELOW.y} ${BELOW.z} 0`);
    if (!(await until(ctx, async () => isBelow(await rowOf(a, SHE)), 30_000))) throw new Unjudged('the line did not move her');
    await ctx.sleep(12_000); // two of the simulator's records of the cell, five seconds apart
    if (!isBelow(await rowOf(a, SHE))) throw new Unjudged(`she did not stay below: ${at(await rowOf(a, SHE))}`);
    await restartPeer(ctx, a);
  });
  const back = await until(ctx, async () => onSpot(await rowOf(a, SHE)), 60_000, 1_000), r = await rowOf(a, SHE);
  assert.ok(back, `the new simulator has her at ${at(r)}, not on her spot ${at(SPOT)}`);
  ctx.log(`   after the restart: ${at(r)}`);
}
export const PARTS = { 290101: talk, 290102: fight, 290103: again };
const SAID = /darvame|face-turn|off its spot|under its spot/i;
export const LOOKS = { 290101: [[], [SHE], SAID], 290102: [[], [SHE], SAID], 290103: [[], [SHE], SAID] };

export default (ctx) => runParts(ctx, CELL, { id: 's2493', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2493_ONLY);
