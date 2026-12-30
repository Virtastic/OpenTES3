// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Players before the camera on the crab's shore west of Seyda Neen, at a fixed hour under a clear sky (s2451, s2452): nobody within 3,000 units but the crab, nothing placed within 700.
// server/test/s2452plan.test.ts reads the ground. P = what _parts.mjs hands to a part.
import assert from 'node:assert/strict';
import { poseOf, snapTo } from './_dayone.mjs';
import { forceWeather, pinHour, setupCamera } from './_fixedpose.mjs';
import { toughen } from './_journey.mjs';
import { BOOT, SEYDA, rowOf } from './_phase.mjs';
import { seam } from './_trib.mjs';

export const SHORE = { x: -15218, y: -67712, z: 260 }, CRAB = 'mudcrab', SIDE = 350;
/** A frozen clock and a sky of one's own (pinHour rests to the hour), and duels. */
export const RULES = '\n[content]\nenforce = "off"\n[rules]\npvp = true\nrestSky = "personal"\n[time]\nscale = 0\n';
export const HOUR = { night: 1, noon: 12 };
export const TIERS = ['low', 'mid', 'high'];
export const RENDERER = /webgpu/.test(process.env.SMOKE_GL ?? '') ? 'webgpu' : 'webgl2';

export const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** The middle of the picture on the point `up` above the feet of `p` (face: aims from the hand, 24 below the eye). */
export const look = (c, p, up) => c.cmd(`face:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + up - 24)}`);
export const shape = async (c) => Number(await c.eval('innerWidth / innerHeight')) || 2;

export async function hour(ctx, c, name) {
  const h = await pinHour(ctx, c, HOUR[name]);
  if (h.problem) throw new Error(`${c.name}: no ${name}: ${h.problem}`);
}
/** `names` in `cell`, first person, clear sky, at `at`, `steps` times stronger (c.top = the full bar). `query` goes to the page. */
export async function players(ctx, P, tag, names, { tier = 'high', steps = 3, at = 'night', cell = SEYDA, query = '' } = {}) {
  return P.setup(`${names.length} players in ${cell}`, async () => {
    const cs = await Promise.all(names.map((x) => ctx.launchClient(`${tag}-${x}`, `&tier=${tier}${query}`, { ...BOOT, startCell: cell }).then((c) => { P.on(c); return c; })));
    await Promise.all(cs.map(async (c) => {
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} sees the people of the cell`);
      await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, `${c.name}: the simulator reports the bars`);
      assert.equal(await c.eval('(window.__omwTier||{}).tier'), tier, `${c.name}: the quality step that was asked for`);
      await c.dismissTour().catch(() => {});
      if (cell === SEYDA) { // a room has neither weather nor sun
        await setupCamera(ctx, c);
        await forceWeather(ctx, c, ['Bitter Coast Region'], 0);
        await hour(ctx, c, at);
      }
      if (steps) c.top = await toughen(ctx, c, steps);
    }));
    return cs;
  });
}
/** Stands `c` at `p` and answers where that is; never more than 60 units off, and level with `with_`, or the picture shows something else. */
export async function stand(ctx, c, p, with_ = null, what = 'the shore') {
  await snapTo(ctx, c, p, { within: 60, what });
  await ctx.sleep(2_000);
  const at = await poseOf(c);
  if (with_ && Math.abs(at.z - with_.z) > 70) throw new Error(`${c.name} stands ${Math.round(at.z - with_.z)} higher than whom it looks at`);
  return at;
}
/** Whoever is filmed must not be bitten, so the crab goes first. */
export async function noCrab(ctx, P, c) {
  await P.setup('the crab is gone', async () => {
    seam(ctx, c, `the ${CRAB} of the shore is killed by hitn:`);
    for (let i = 0; i < 8; i++) { const r = await rowOf(c, CRAB); if (!r || r.dead) return; await c.cmd(`hitn:${CRAB}:60`); await ctx.sleep(1_000); }
    throw new Error('it still lives');
  });
}
