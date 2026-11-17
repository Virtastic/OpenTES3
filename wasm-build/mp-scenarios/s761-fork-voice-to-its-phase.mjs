// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s761: A FORK'S COPY IS HEARD IN ITS PHASE (OT3-720). B's blows fork a peaceful
// townsperson X into B's phase (s638's setup). The copy fights B on the peer, and the peer's
// engine voices it (attack and hit lines, actors.lua noteVoice). Before OT3-720 a copy had no
// content ref and no net id, so every note the peer made about it was dropped: its voice, a
// scripted Say, AI-done, travel. B fought a silent NPC. Now those notes go out as X's original
// plus `vphase`, and the server relays them to B's phase only.
// What it proves:
//   1. B's blows fork X (one phase.fork for X, attacker B), and the copy fights back.
//   2. B's client hears at least one relayed line from X during the fight (the `saysHeard` mirror
//      counts the ActorSay lines played on a puppet, by record id).
//   3. A stands beside the fight in the base phase. A's line count from X is LOGGED, not asserted:
//      the calm original may greet A's avatar on the peer (a hello is relayed the same way), so
//      a count there is not by itself a leak. The phase scoping is proven by phasevariants.test.ts
//      (OT3-720: Say, voice, done, travel and feelings of a copy reach K only).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the picked townsperson fights back rather than flees,
// and the peer's AI rolls at least one attack or hit voice for it in 60 s (vanilla rolls one on
// most swings; the peer sends at most one per actor every 2 s).
// RETAIL DATA + a simulating sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { METRICS_RULES, PEACEFUL, RETAIL, SEYDA, pickShared, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 20 * 60_000;
const heardFrom = async (c, recordId) => {
  const raw = String(await c.eval('window.omw.state.saysHeard||""'));
  for (const part of raw.split(';')) {
    const i = part.lastIndexOf('=');
    if (i > 0 && part.slice(0, i).toLowerCase() === recordId.toLowerCase()) return Number(part.slice(i + 1)) || 0;
  }
  return 0;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['fv-a', 'fv-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`the mark: "${X}"`);
  await toughen(ctx, b);
  const x0 = await rowOf(a, X);
  await a.cmd(`snapto:${Math.round(x0.x + 70)},${Math.round(x0.y)},${Math.round(x0.z + 8)}`);
  await b.cmd(`snapto:${Math.round(x0.x - 90)},${Math.round(x0.y + 30)},${Math.round(x0.z + 8)}`);
  await ctx.sleep(4_000);
  const a0 = await heardFrom(a, X), b0 = await heardFrom(b, X);

  // --- 1. the fork.
  await b.cmd(`hitn:${X}:2`);
  const fork = await waitSrv(ctx, 'phase.fork', (es) => es.find((e) => e.refId === X), 30_000, `B's blow on "${X}" forked it`);
  ctx.log(`fork ${fork.id} for "${X}"`);

  // --- 2 + 3. sixty seconds of fight beside A.
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    const xr = await rowOf(a, X);
    if (xr && Math.hypot(xr.x - x0.x, xr.y - x0.y) > 150) await a.cmd(`snapto:${Math.round(xr.x + 70)},${Math.round(xr.y)},${Math.round(xr.z + 8)}`);
    await b.cmd(`hitn:${X}:2`);
    await ctx.sleep(3_000);
    if ((await heardFrom(b, X)) > b0 && Date.now() > until - 40_000) break; // heard, and A had 20 s to hear it too
  }
  const heardA = (await heardFrom(a, X)) - a0, heardB = (await heardFrom(b, X)) - b0;
  ctx.log(`lines from "${X}": B heard ${heardB}, A heard ${heardA}`);
  assert.equal(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === X).length, 1, `B's blows on "${X}" must fork exactly once`);
  assert.ok(heardB > 0, `B never heard "${X}"'s copy in 60 s of its fight: the peer's notes about a fork's copy are still dropped (or it never voiced a line)`);
  if (heardA > 0) ctx.log(`NOTE: A heard ${heardA} line(s) from "${X}" (the calm original's hellos, or a leak: read the server log)`);
  assert.deepEqual(a.luaErrors().concat(b.luaErrors()).slice(0, 5), [], 'no Lua error along the way');
  ctx.log("PASS: the fork's copy was heard in B's phase");
}
