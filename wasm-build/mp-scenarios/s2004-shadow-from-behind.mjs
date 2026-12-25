// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2004 (OT3-2128): WHAT STANDS BEHIND YOU SHADES THE GROUND BEFORE YOU. With the sun at the player's back the shadow
// of a house, a tree or a friend behind them was missing, on both renderers: the cascade's near plane was fitted to
// the view and the web has no depth clamp, so those casters were clipped out of the shadow map.
//
// One retail client per renderer, tier high (object shadows on), clear sky, 9:00, the clearing of SPOT. The view goes
// along the light (window.__omwShadowStats dx, dy: the sun is exactly behind), 25 degrees down onto the ground. The
// ground patch (PATCH) is read, then a tower is placed TOWER_AT units BEHIND the player
// (PlaceAtPC "ex_common_tower_thatch" 1 500 1): nothing in the picture changes but its shadow. FAILS when the patch
// is not at least DARKER (12%) darker afterwards. Then the player turns to look at the tower and back: the patch
// must be as dark as before (the shadow does not come and go). Out: wasm-build/harness-out/s2004/.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2004 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22): the pure half is server/test/webgpu-oncescenarios.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { RENDERERS, acceptSkip, atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';
import { runLine } from './_trib.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's2004');
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';
export const SPOT = 'hill-coast'; // open ground above Seyda Neen, no roof between it and the morning sun
/** x\ex_common_tower_thatch.nif: 1332 units above its origin, which PlaceAtPC puts at the player's feet, 304 to a side.
 *  (The lighthouse has its origin near the top, 321 below the roof: its shadow ends before the patch.) */
export const TOWER = 'ex_common_tower_thatch', TOWER_TOP = 1332;
export const TOWER_AT = 500;
export const HOUR = 9;
export const FORCED = REGIONS.slice(0, 2); // SPOT is in the Ascadian Isles, the start in the Bitter Coast
export const PATCH = { x: 0.35, y: 0.45, w: 0.3, h: 0.25 }; // of the canvas: the ground 160-300 units ahead, no HUD
export const DARKER = 0.12;

/** The yaw (degrees, 0 north, 90 east) that looks along the light. Pure. */
export const yawAlong = (dx, dy) => (Math.atan2(dx, dy) * 180) / Math.PI;

/** lit, shaded, back: the patch's mean luminance before the tower, with it, and after turning away and back. Pure. */
export function shadeVerdict({ lit, shaded, back }) {
  const out = [];
  if (!(shaded <= lit * (1 - DARKER))) out.push(`the ground stays lit with a tower between it and the sun (luminance ${lit.toFixed(1)} -> ${shaded.toFixed(1)})`);
  else if (Math.abs(back - shaded) > (lit - shaded) / 2) out.push(`the shadow changed by turning away and back (${shaded.toFixed(1)} -> ${back.toFixed(1)}, lit ${lit.toFixed(1)})`);
  return out;
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  mkdirSync(OUT, { recursive: true });
  const failures = [];
  for (const renderer of RENDERERS) {
    const c = await bootClient(ctx, renderer, `shade-${renderer}`, '&tier=high');
    await c.dismissTour?.();
    failures.push(...await sameWorld(ctx, c, { hour: HOUR, regions: FORCED, weather: WEATHER.clear }));
    const spot = poseOf(SPOT);
    await atPose(ctx, c, spot);
    const sun = JSON.parse(String(await c.eval('JSON.stringify(window.__omwShadowStats||null)')) || 'null');
    assert.ok(sun?.light, `${renderer}: no shadow light at 9:00 (${JSON.stringify(sun)}): a release bake, or shadows off`);
    const yaw = yawAlong(sun.dx, sun.dy), look = { ...spot, yaw, pitch: 25 };
    const patch = async (name) => {
      await atPose(ctx, c, look);
      return (await c.frameStats(PATCH, join(OUT, `${renderer}-${name}.png`))).meanLum;
    };
    const lit = await patch('1-lit');
    await runLine(ctx, c, 'fargoth', `PlaceAtPC "${TOWER}" 1 ${TOWER_AT} 1`);
    const shaded = await patch('2-tower-behind');
    await atPose(ctx, c, { ...look, yaw: yaw + 180, pitch: 0 }, { snap: false });
    await c.screenshot(join(OUT, `${renderer}-3-the-tower.png`));
    const back = await patch('4-back');
    ctx.log(`SHADE ${renderer}: sun ${sun.elev} degrees high; ground ${lit.toFixed(1)} lit, ${shaded.toFixed(1)} with the tower behind, ${back.toFixed(1)} after turning round and back`);
    failures.push(...shadeVerdict({ lit, shaded, back }).map((p) => `${renderer}: ${p}`));
    if (renderer === 'webgpu') failures.push(...faultLines(c));
    c.close();
  }
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: a tower behind the player shades the ground before them');
}
