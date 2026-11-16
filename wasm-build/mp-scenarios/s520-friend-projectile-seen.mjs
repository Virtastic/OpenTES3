// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s520 (OT3-517): A FRIEND'S SPELL BOLT FLIES ON YOUR SCREEN, AND CANNOT HURT YOU. Arrows, bolts,
// thrown weapons and spell bolts used to be invisible to everyone but the shooter: the puppet
// played the cast and nothing flew. Now the shooter's engine notes the launch
// (projectilemanager.cpp -> mp.takeProjectileLaunches), combat.lua sends CombatProjectile, the
// server relays it to the 3x3 around the shooter, and the viewer's engine flies a COSMETIC copy
// from the shooter's puppet (mp.launchCosmeticProjectile). The copy can never hit: processHits
// drops it on contact without projectileHit / CastSpell::inflict.
//
// The shooter casts retail Fireball (a TARGET spell: a real bolt) AT THE VIEWER, PvP off. Proof:
//   1. the shooter sent it (projSent), the viewer flew it from the shooter's puppet (projFlownLast
//      names magic, fireball and the shooter's id);
//   2. the viewer's bars (peer-reported) did not drop: neither the real bolt (PvP off) nor the
//      cosmetic copy (no hit path at all) touched them.
// Arrows are the same C++ path (launchProjectile) with no harness hook to equip a bow yet; the
// Lua runner pins both kinds. Written without a run (fan-out agent): needs a rebaked engine.
import assert from 'node:assert/strict';
import { prepareCast, castAt } from './_spell.mjs';

const FIREBALL = 'fireball'; // Morrowind.esm: target, Fire Damage
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const parseBars = (s) => { const m = /^(\d+)\/(\d+)$/.exec(String(s ?? '')); return m ? { c: Number(m[1]), b: Number(m[2]) } : null; };

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [viewer, shooter] = await Promise.all([ctx.launchClient('viewer', '', BOOT), ctx.launchClient('shooter', '', BOOT)]);
  await viewer.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the viewer\'s bars');
  await shooter.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, 'shooter knows its id');
  await viewer.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, 'viewer knows its id');
  const shooterId = Number(await shooter.eval('window.omw.state.playerId'));
  const viewerId = Number(await viewer.eval('window.omw.state.playerId'));
  await shooter.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${viewerId}))`, STEP, 'shooter puppets the viewer');
  await viewer.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${shooterId}))`, STEP, 'viewer puppets the shooter');

  // Stand 400 units off the viewer so the bolt has a flight to see.
  const puppetOf = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(viewerId))}]||{})`;
  const at = JSON.parse(await shooter.eval(`JSON.stringify(${puppetOf})`));
  await shooter.cmd(`snapto:${Math.round(at.x + 400)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(3_000);
  await prepareCast(shooter, ctx, FIREBALL, 'destruction');
  const before = parseBars(await viewer.eval('window.omw.state.selfStats'));
  const flown0 = Number(await viewer.eval('window.omw.state.projFlown||0'));
  ctx.log(`viewer id=${viewerId} bars ${before?.c}/${before?.b}; shooter id=${shooterId} casts ${FIREBALL} at the viewer`);

  const deadline = Date.now() + 90_000;
  let flown = flown0, casts = 0;
  while (Date.now() < deadline && flown <= flown0) {
    const p = JSON.parse(await shooter.eval(`JSON.stringify(${puppetOf})`));
    await castAt(shooter, ctx, p); casts++;
    flown = Number(await viewer.eval('window.omw.state.projFlown||0'));
  }
  const sent = Number(await shooter.eval('window.omw.state.projSent||0'));
  const last = String(await viewer.eval('window.omw.state.projFlownLast||""'));
  ctx.log(`after ${casts} cast(s): shooter projSent=${sent}; viewer projFlown=${flown} last=${last}`);
  assert.ok(sent >= 1, 'the shooter never sent CombatProjectile: the engine noted no launch (projectilemanager.cpp hook) or combat.pollLaunches never ran');
  assert.ok(flown > flown0, 'the viewer never flew the shooter\'s bolt: the relay, MP_CombatProjectile or mp.launchCosmeticProjectile refused it');
  assert.equal(last, `magic:${FIREBALL}:${shooterId}`, 'the flown shot is not the shooter\'s fireball from the shooter\'s puppet');

  // THE SAFETY PROPERTY: give every bolt time to arrive, then the viewer's bars are where they were.
  await ctx.sleep(4_000);
  const after = parseBars(await viewer.eval('window.omw.state.selfStats'));
  ctx.log(`viewer bars ${before?.c} -> ${after?.c}`);
  assert.ok(before && after, 'the viewer\'s bars were not reported');
  assert.ok(after.c >= before.c, `the viewer lost health (${before.c} -> ${after.c}) with PvP off: a cosmetic bolt (or the real one) hurt them`);
  ctx.log('ok: a friend\'s spell bolt flew on the viewer\'s screen and hurt nobody');
}
