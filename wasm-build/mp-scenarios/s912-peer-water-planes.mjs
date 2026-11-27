// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s912: THE SIM PEER'S WATER PLANES WITH EXTERIORS AND INTERIORS HELD SIDE BY SIDE (OT3-912,
// OT3-913). PhysicsSystem has one shared water plane (water walking, projectiles hitting water,
// the door rays in Scene::addObject). Vanilla's Scene::loadCell set it from each cell it loaded;
// the peer holds the exteriors and many interiors at once, so the last cell loaded decided for
// all of them: a dry interior loaded after the exteriors switched the exteriors' water off
// (OT3-912). And the shared plane is room 0, the exterior (phasefilter.hpp roomOf), so a held
// interior with water had no plane its own bodies could meet (OT3-913).
// What it proves, from the peer's own "[mp] water planes" line (waterplane.hpp
// describeSimPeerWater, said whenever the decision changes; parsed by _waterplanes.mjs):
//   1. A in Seyda Neen (the peer holds the exterior), then B in a DRY interior (Arrille's
//      Tradehouse): the peer lists the tradehouse as a held dry interior and the shared plane is
//      still on at -1 (the ESM3 exterior level) because an exterior is held.
//   2. C in a WET interior (Addamasartus, water at -760 in Morrowind.esm INTV): the peer gives
//      Addamasartus a room plane of its own at -760, and the shared plane is still on at -1.
//   3. No line said while an exterior was held ever turned the shared plane off or moved it.
// The room filtering of those planes (who meets which) is covered by testwaterplane.cpp and the
// phasefilter host tests; this is the real engine's scene wiring (scene.cpp was first compiled by
// the bake).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Seyda Neen, Arrille's Tradehouse" and "Addamasartus" are valid ?start= cells and the
//     managed peer holds both (an interior anchor per player);
//   - Addamasartus' smugglers do not kill a toughened C within the scene (C is refilled).
// RETAIL DATA (Morrowind.esm) + managed peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, peerLines } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { exteriorPlaneOn, listsDry, roomPlaneOf, waterPlaneLines } from './_waterplanes.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const DRY = "Seyda Neen, Arrille's Tradehouse";
const WET = 'Addamasartus';
const WET_LEVEL = -760; // Morrowind.esm CELL "Addamasartus" INTV

const cellIs = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`;
const held = 'String(window.omw.state.authorityHolder||"none") !== "none"';
const planes = (ctx) => waterPlaneLines(peerLines(ctx));
const said = (ctx) => planes(ctx).slice(-6).map((p) => p.text.slice(p.text.indexOf('water planes'))).join(' || ') || '(no water planes line from the peer)';

async function waitPlanes(ctx, pred, what) {
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(1_000)) {
    const hit = planes(ctx).find(pred);
    if (hit) return hit;
  }
  assert.fail(`${what}: the peer never said so (its last water planes lines: ${said(ctx)})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: Morrowind.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // 1. The exterior first, then a dry interior beside it.
  const a = await ctx.launchClient('wp-a', '', BOOT);
  await a.waitFor(held, 180_000, 'A: Seyda Neen has a holder (the managed peer anchors it)');
  const b = await ctx.launchClient('wp-b', '', { ...BOOT, startCell: DRY });
  await b.waitFor(cellIs(DRY), 180_000, `B starts in "${DRY}"`);
  await b.waitFor(held, 180_000, `B: "${DRY}" has a holder (the peer holds it beside the exterior)`);
  const dry = await waitPlanes(ctx, (p) => listsDry(p, DRY), `the peer lists "${DRY}" among its held dry interiors`);
  ctx.log(`dry interior held: ${dry.text.slice(dry.text.indexOf('water planes'))}`);
  assert.ok(exteriorPlaneOn(dry), `OT3-912: with "${DRY}" loaded after the exterior the shared plane is not on at the exterior level (-1) for the held exterior: ${dry.text}`);

  // 2. A wet interior: its own room plane at its own level.
  const c = await ctx.launchClient('wp-c', '', { ...BOOT, startCell: WET });
  await c.waitFor(cellIs(WET), 180_000, `C starts in "${WET}"`);
  await toughen(ctx, c, 3).catch((e) => ctx.log(`(C's toughen: ${e.message})`)); // the smugglers are hostile
  await c.waitFor(held, 180_000, `C: "${WET}" has a holder`);
  const wet = await waitPlanes(ctx, (p) => roomPlaneOf(p, WET) !== null, `OT3-913: the peer gives "${WET}" a water plane of its own`);
  ctx.log(`wet interior held: ${wet.text.slice(wet.text.indexOf('water planes'))}`);
  assert.equal(roomPlaneOf(wet, WET).level, WET_LEVEL, `OT3-913: "${WET}"'s room plane is not at its own level ${WET_LEVEL}: ${wet.text}`);
  assert.ok(exteriorPlaneOn(wet), `OT3-912: a wet interior moved or switched the exteriors' shared plane: ${wet.text}`);

  // 3. Never off, never moved, while an exterior was held.
  const all = planes(ctx);
  const first = all.findIndex((p) => p.shared.why === 'exterior');
  const bad = all.slice(Math.max(0, first)).filter((p) => p.shared.why !== 'exterior' || !exteriorPlaneOn(p));
  ctx.log(`${all.length} water planes line(s) from the peer; ${bad.length} after the first exterior that did not keep the shared plane on at -1`);
  assert.equal(bad.length, 0, `OT3-912: the shared plane left the exterior's hands with an exterior held: ${bad.map((p) => p.text).join(' || ')}`);
  ctx.log(`PASS: the dry interior left the exteriors' water on at -1, and ${WET} got its own plane at ${WET_LEVEL}`);
}
