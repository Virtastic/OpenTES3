// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s219: CONTROL FOR s218 -- [rules] hitPrediction = false (OT3-289's switch, sent to the client in
// SessionWelcome.flags). The same 150 ms fight: blows still land (the peer's health drops reach
// the client), and hitPredicted never rises -- the feedback plays only with the confirming drop.
import assert from 'node:assert/strict';
import { blows, fightAndSample } from './_hitfeel.mjs';
import { RETAIL } from './_phase.mjs';

export const managedPeer = true;
export const serverEnv = { OMWMP_NET_DELAY_MS: '150' };
export const serverRules = '\n[rules]\nhitPrediction = false\nrespawnCellKey = ""\n';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { victim, swings, samples } = await fightAndSample(ctx, 'hf-off');
  const { preds, drops } = blows(samples);
  ctx.log(`"${victim}": ${swings} swing(s), ${preds.length} predicted hit(s), ${drops.length} health drop(s)`);
  assert.ok(drops.length > 0, `no blow landed on the ${victim} in ${swings} swings: the control measured nothing`);
  assert.equal(preds.length, 0, `hitPredicted rose ${preds.length} time(s) with hitPrediction = false`);
  ctx.log('PASS: with prediction off, blows land and nothing is predicted');
}
