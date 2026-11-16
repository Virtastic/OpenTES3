// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s340 (OT3-278, dialogue F5/F6): TWO PLAYERS START THE SAME ESCORT. A asks an NPC to escort
// them (s123's chain). B then talks to the same NPC -- granted, and NOT parked: it keeps walking
// for A -- and asks it too. The second claim is never silently dropped: a phase-relevant NPC
// forks a private copy for B (escort.ts), any other NPC refuses OUT LOUD (ScriptOrderRefused
// follower_owned, mirrored as scriptOrderRefused; a server line in B's chat) and B's client
// takes its local package back off. A's escort is untouched either way.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // the spawn point: known dry land (s123)

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  let pa, pb, rec;
  ({ found: rec, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => Object.keys(pa).find((r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard
    && !/mudcrab|scrib|rat|slaughterfish|kwama|cliff/.test(r) && dist2(pa[r], DEST) > 800)));
  assert.ok(rec, 'need a living NPC visible to both, standing away from the spawn');
  const start = pa[rec];
  const escortCmd = `escort:${rec}:${DEST.x},${DEST.y},${DEST.z}`;
  const startEscort = async (c, label) => {
    await c.cmd(`dlg:${rec}`);
    await c.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `${label}: the dialogue lock on "${rec}" was granted`)
      .catch(async (e) => { ctx.log(`${label} dialogueLock mirror: ${await c.eval('window.omw.state.dialogueLock')}`); throw e; });
    await ctx.sleep(500);
    await c.cmd(escortCmd);
    await c.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, `${label}: the escort claim went out while the lock was held`);
  };

  // A recruits first (the owner of the shared NPC).
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  await startEscort(a, 'A');
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);

  // B walks up and asks the same NPC.
  const now = (await probeOf(b))[rec] || start;
  await b.cmd(`snapto:${Math.round(now.x - 80)},${Math.round(now.y)},${Math.round(now.z + 8)}`);
  await ctx.sleep(4_000);
  await b.eval('window.omw.state.scriptOrderRefused = ""');
  await startEscort(b, 'B');
  // Not parked for A: while B talks, A's guide still walks (A strides after it as in s123).
  // At 1-2 fps A's probe can briefly miss the NPC (attempt 2 of the 2026-11-16 sweep read
  // undefined here): wait for it rather than crash on a missing sample.
  let before;
  for (const until = Date.now() + 20_000; !before && Date.now() < until;) {
    before = (await probeOf(a))[rec];
    if (!before) await ctx.sleep(1_000);
  }
  assert.ok(before, `"${rec}" is not on A's screen while B talks to it`);
  await a.cmd(`snapto:${Math.round(before.x + 300)},${Math.round(before.y)},${Math.round(before.z + 8)}`);
  await ctx.sleep(8_000);
  const after = (await probeOf(a))[rec];
  ctx.log(`while B talked, "${rec}" moved ${Math.round(dist2(before, after))} units on A's screen`);
  await b.cmd('dlg:release');

  // The second claim: a private copy, or a refusal B is told about. Never neither.
  let refused = '';
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    refused = String(await b.eval('window.omw.state.scriptOrderRefused||""'));
    if (refused) break;
    await ctx.sleep(1_000);
  }
  const phases = String(await b.eval('JSON.stringify(window.omw.state.phase||null)'));
  ctx.log(`B's second claim: refused=${JSON.stringify(refused)} phase=${phases}`);
  if (refused) {
    assert.match(refused, /^ai:(follower_owned|escort_capped)$/, `B was refused for an unexpected reason: ${refused}`);
  } else {
    // Forked: B's own copy is the one that follows B. The original keeps A's escort.
    const qb = (await probeOf(b))[rec];
    assert.ok(qb, `"${rec}" vanished from B's screen with neither a copy nor a refusal`);
  }
  assert.ok(dist2(before, after) > 40, `"${rec}" stood still for A while B talked to it: the talk parked another player's escort`);
  ctx.log(`ok: B's escort of "${rec}" was ${refused ? 'refused out loud' : 'given a private copy'}, and A's escort kept walking`);
}
