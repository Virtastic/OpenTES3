// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2511 (OT3-3837, finding 2941): WHO INTERRUPTS A REST OVER A CELL'S BORDER IS THE SLEEPER'S, AND FIGHTS THEM.
//
// A stands 48 units from the eastern border of Seyda Neen's cell (-2,-9 to -1,-9, at y -67584 the ground is at z 320), so the spot 120
// units to the east lies in the next cell. B stands beside A and has no part in it.
//   1. The assassin is built once on A's page, not on B's; the server says "private" and never "unasked".
//   2. It strikes A: A's bar falls within 40 s. (As everybody's, no avatar met it and it only stood there.)
// RETAIL DATA + managed sim peer + TEST_HOOKS. Two players. Unrun at commit time.
import assert from 'node:assert/strict';
import { barsOf, poseOf, toughen } from './_journey.mjs';
import { BOOT, RETAIL, srvEvents } from './_phase.mjs';
import { until } from './_peerdown.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const REC = 'db_assassin1', BORDER = -8192;
const count = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter((r) => String(r).toLowerCase() === REC).length;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('edge-a', '', BOOT), ctx.launchClient('edge-b', '', BOOT)]);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await toughen(ctx, a, 2);
  await a.cmd(`snapto:${BORDER - 48},-67584,340`);
  await b.cmd(`snapto:${BORDER - 300},-67584,340`);
  await ctx.sleep(8_000); // the simulator takes the cell beside
  const at = await poseOf(a);
  assert.ok(at.x < BORDER && at.x + 120 > BORDER, `NOT JUDGED: A stands at ${at.x}, not beside the border`);
  const had = [await count(a), await count(b)], hp = (await barsOf(a)).c;
  await a.cmd(`scriptspawn:${REC}`);
  await until(ctx, 30_000, 'the assassin was never built on A\'s page', async () => (await count(a)) > had[0]);
  const put = srvEvents(ctx, 'world.spawn').filter((e) => e.recordId === REC).pop();
  ctx.log(`named in ${put?.cellKey}`);
  assert.equal(put?.cellKey, '-1,-9', 'NOT JUDGED: it does not stand over the border');
  await until(ctx, 40_000, 'the assassin never struck A', async () => (await barsOf(a)).c < hp - 1);
  assert.equal(await count(a), had[0] + 1, 'one assassin for A');
  assert.equal(await count(b), had[1], 'B, who has no part in it, was shown the assassin');
  ctx.log('PASS: the ambusher over the border is A\'s alone, and fights A');
}
