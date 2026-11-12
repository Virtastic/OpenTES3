// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s218: THE BLOW FEELS LIKE IT LANDED AT SWING TIME, EVEN 150 ms AWAY (OT3-289 hit prediction,
// puppet.lua predictHit). The peer resolves every melee blow (its avatar swings); the health drop
// comes back a round trip later. With [rules] hitPrediction = true (the default) the attacker's
// client plays the cosmetic half of a landed blow on the NPC puppet at contact -- sound, blood,
// flinch -- and counts it in omw.state.hitPredicted; health and death still arrive only from the
// peer. s164's real fight (sword, real mouse swings, the peer's levelled creature in -2,-7) under
// a 150 ms round trip on every link (OMWMP_NET_DELAY_MS, as s162 sets it).
//
// Asserted from a 25 ms in-page sampler: hitPredicted rises during the fight, and for the first
// landed blow it rises BEFORE the mark's mirrored health drops, by at least half the round trip
// (75 ms) -- prediction is local, the drop waits for the peer. "Within one frame of contact" is
// what the code does (predictHit runs in the puppet's onHit); the harness has no contact event to
// time it against, so it is bounded by the delay instead. s219 is the control (prediction off).
import assert from 'node:assert/strict';
import { blows, fightAndSample } from './_hitfeel.mjs';
import { RETAIL } from './_phase.mjs';

export const managedPeer = true;
export const serverEnv = { OMWMP_NET_DELAY_MS: '150' };
export const serverRules = '\n[rules]\nhitPrediction = true\nrespawnCellKey = ""\n';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { victim, swings, samples } = await fightAndSample(ctx, 'hf-a');
  const { preds, drops } = blows(samples);
  ctx.log(`"${victim}": ${swings} swing(s), ${preds.length} predicted hit(s), ${drops.length} health drop(s); first pred ${preds[0]} ms, first drop ${drops[0]} ms`);
  assert.ok(drops.length > 0, `no blow landed on the ${victim} in ${swings} swings (s164 covers the fight itself)`);
  assert.ok(preds.length > 0, `hitPredicted never rose while ${drops.length} blow(s) landed: the attacker's client played no swing-time feedback (OT3-289)`);
  const firstDrop = drops[0];
  const lead = preds.filter((t) => t <= firstDrop).pop();
  assert.ok(lead !== undefined, `the first health drop (${firstDrop} ms) came before any prediction (${preds[0]} ms): the feedback waited for the peer`);
  assert.ok(firstDrop - lead >= 75, `the prediction led the health drop by only ${firstDrop - lead} ms under a 150 ms round trip: it is not local`);
  ctx.log(`PASS: the first landed blow was felt ${firstDrop - lead} ms before the peer's health drop arrived`);
}
