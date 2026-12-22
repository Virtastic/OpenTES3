// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2041 (OT3-2130 finding 518, OT3-2167 finding 519): AN ASSASSIN PLACED BESIDE A SLEEPER STANDS IN THE ROOM.
//
// Live on 2026-12-21 a Dark Brotherhood assassin sent to a player asleep in Drarayne Thelas' house in Balmora
// was at z -12,074 six seconds later. dbattackScript's line is PlaceAtPC "db_assassin<n>" 1 128 1: 128 units
// behind the player. At three of the five places one can stand beside the bed there (737,-299; 711,-235;
// 801,-325; Morrowind.esm and the collision meshes) there is nothing at all behind the wall.
//
//   1. A stands at each of the three, facing the bed, and the script's line runs on their own engine.
//   2. The sim peer builds one assassin: on A's screen and by the peer's own pose it stays in the room (the
//      floor is at z 7 to 54, the ceiling under 300) and within 400 units for ten seconds.
//   3. The peer never says that it fell out of the world.
// The assassins fight; A is raised first so as to live through three of them.
// RETAIL DATA + managed sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { scriptMove } from './_contract.mjs';
import { poseOf, toughen } from './_journey.mjs';
import { until } from './_peerdown.mjs';
import { BOOT, RETAIL, peerLines } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const HOUSE = "Balmora, Drarayne Thelas' House", BED = { x: 801, y: -235, z: 40 };
const PLACES = [
  { rec: 'db_assassin1', x: 737, y: -299, z: 12 },
  { rec: 'db_assassin1a', x: 711, y: -235, z: 12 },
  { rec: 'db_assassin1b', x: 801, y: -325, z: 60 },
];
const LOW = -60, HIGH = 330, NEAR = 400;

const rowOf = async (c, rec) => JSON.parse((await c.eval('window.omw.state.actorProbe||"{}"')) || '{}')[rec] ?? null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sl-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await toughen(ctx, a, 3);
  await scriptMove(ctx, a, 'fargoth', `Player->PositionCell 57 -221 128 0 "${HOUSE}"`, /^balmora, drarayne thelas. house$/i, "placed in Drarayne Thelas' house");
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 60_000, 'the peer simulates the house');

  for (const p of PLACES) {
    await a.cmd(`snapto:${p.x},${p.y},${p.z}`);
    await ctx.sleep(1_500);
    await a.cmd(`face:${BED.x},${BED.y},${BED.z}`);
    await ctx.sleep(1_000);
    const me = await poseOf(a);
    ctx.log(`A at ${Math.round(me.x)},${Math.round(me.y)},${Math.round(me.z)}: PlaceAtPC "${p.rec}" 1 128 1`);
    await a.cmd(`mwscript:drarayne thelas:PlaceAtPC "${p.rec}" 1 128 1`);
    await until(ctx, 30_000, `the assassin ${p.rec} was never built`, async () => (await rowOf(a, p.rec)) !== null);
    for (let i = 0; i < 10; i++) {
      const r = await rowOf(a, p.rec), at = await poseOf(a);
      assert.ok(r, `${p.rec} is gone from A's engine after ${i} s`);
      const say = `${p.rec} after ${i} s: drawn at ${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z)}, by the peer at z ${Math.round(r.hz ?? NaN)}, A at ${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}`;
      assert.ok(r.z > LOW && r.z < HIGH, `outside the room on A's screen: ${say}`);
      if (typeof r.hz === 'number') assert.ok(r.hz > LOW && r.hz < HIGH, `outside the room on the sim peer: ${say}`);
      assert.ok(Math.hypot(r.x - at.x, r.y - at.y) < NEAR, `not beside the sleeper: ${say}`);
      if (i === 9) ctx.log(`ok: ${say}`);
      await ctx.sleep(1_000);
    }
    await a.cmd(`killnpc:${p.rec}`);
    await ctx.sleep(1_500);
  }
  const fell = peerLines(ctx).filter((l) => /db_assassin\w* \(.*fell out of the world/.test(l)); // actors.lua voidHealOne
  assert.equal(fell.length, 0, `the peer had to put a body back: ${fell.slice(-3).join(' | ')}`);
  ctx.log('ok: three assassins, three places with nothing behind the wall, all in the room');
}
