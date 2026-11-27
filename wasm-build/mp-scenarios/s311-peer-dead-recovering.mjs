// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s311 (OT3-311): THE PEER STAYS DEAD PAST refuseJoinsAfterSec, AND EVERYONE GETS IN ANYWAY.
// s119 proves a short peer restart keeps players in. This is the long outage (OT3-278/301): the
// server's own peer is killed and KEPT dead (re-killed as the supervisor respawns it) past
// [simPeer].refuseJoinsAfterSec, shortened here to seconds.
//   - a NEW joiner is refused with the recovering message (SHUTDOWN, recovering) and keeps
//     redialling on its own;
//   - the player ALREADY in sees the recovering state (SimReady 0, the "simulation is
//     restarting" banner) and is NOT disconnected inside outageGraceSec;
//   - the peer is then allowed back: both end up in the world with no server restart and no
//     player action, and NPCs move again.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
// Timers in seconds, not minutes. outageGraceSec well past the scenario: the insider must NOT be
// evicted. exitAfterUnsimulatedSec 0: no last-resort exit (that would be a server restart).
// peerCrashQuarantine off (OT3-863, as s865 for OT3-861): the killer re-kills every respawn within
// 2 s, a warm peer says hello in ~1.7 s, and A (in the world, frames in flight) takes a strike at
// the first kill and at any kill after a hello: two = KICKED by OT3-278, for the scenario's own kills.
// Since OT3-862 a SIGKILL strikes nobody; the rule stays off as belt and braces.
export const serverRules = `
[limits]
peerCrashQuarantine = false
[simPeer]
refuseJoinsAfterSec = 5
outageGraceSec = 1800
exitAfterUnsimulatedSec = 0
restartBackoffMs = 5000
recoverRetryMinSec = 10
recoverRetryMaxSec = 20
alertAfterRecoveringSec = 0
[rules]
respawnCellKey = ""
`;

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const st = async (c, key) => String(await c.eval(`String((window.omw && window.omw.state && window.omw.state.${key}) || "")`));
const holderOf = (c) => st(c, 'authorityHolder');

async function waitUntil(ctx, what, pred, ms) {
  const by = Date.now() + ms;
  while (Date.now() < by) {
    if (await pred()) return;
    await ctx.sleep(1_000);
  }
  throw new Error(`timed out: ${what}`);
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await waitUntil(ctx, 'the server never brought its peer up', async () => { const h = await holderOf(a); return h !== '' && h !== 'none'; }, 300_000);
  ctx.log(`peer up, holder=${await holderOf(a)}`);
  const reconnectsA0 = Number(await st(a, 'reconnectTotal') || 0);

  // KEEP IT DEAD. KILL, like a crash (the engine ignores TERM; s119), by exact process name, and
  // again whenever the supervisor respawns it, until the checks below are done.
  let kills = 0;
  const kill = () => {
    try {
      const n = Number(execSync('pgrep -x openmw | wc -l', { encoding: 'utf8' }).trim() || 0);
      if (n > 0) { execSync('pgrep -x openmw | xargs -r kill -9'); kills++; }
    } catch (e) { ctx.log('kill failed: ' + e.message); }
  };
  kill();
  const killer = setInterval(kill, 2_000);
  try {
    // The insider sees the outage: SimReady 0 (the banner's trigger), still Joined.
    await a.waitFor('window.omw.state.simReady === "0"', 120_000, 'A is told the world is unsimulated (SimReady 0)');
    const banner = await a.eval('!!document.getElementById("omw-sim-restarting")');
    ctx.log(`A: SimReady 0, restarting banner shown=${banner}`);
    await ctx.sleep(8_000); // past refuseJoinsAfterSec (5 s): the world is now "recovering"

    // A NEW joiner: refused with the recovering flag, and it keeps dialling on its own.
    const b = await ctx.launchClient('bot-b', '', {
      ...BOOT,
      waitExpr: 'window.omw && window.omw.state && window.omw.state.serverRecovering === "1"',
      waitWhat: 'B refused with SHUTDOWN recovering',
      expectStuckLoading: true,
    });
    ctx.log('B was refused as recovering');
    assert.notEqual(await st(b, 'state'), 'Failed', 'a recovering refusal must not dead-end at Failed');
    const att0 = Number(await st(b, 'reconnectAttempt') || 0);
    await waitUntil(ctx, 'B keeps redialling while the world recovers',
      async () => Number(await st(b, 'reconnectAttempt') || 0) >= att0 + 2 && (await st(b, 'state')) !== 'Failed', 180_000);
    ctx.log(`B redialled (reconnectAttempt ${att0} -> ${await st(b, 'reconnectAttempt')}), still not Failed`);

    // The insider is still in: not sent to the reconnect screen inside the grace.
    assert.equal(await st(a, 'state'), 'Joined', 'A must stay in the world during the outage');
    assert.equal(Number(await st(a, 'reconnectTotal') || 0), reconnectsA0, 'A was disconnected inside outageGraceSec');

    // LET IT BACK. The supervisor's own backoff / recovery probe restarts it; nobody touches a client.
    clearInterval(killer);
    ctx.log(`peer allowed back after ${kills} kill(s)`);
    await waitUntil(ctx, 'the peer never came back (no holder again)', async () => { const h = await holderOf(a); return h !== '' && h !== 'none'; }, 400_000);
    ctx.log(`peer back, holder=${await holderOf(a)}`);
    await b.waitFor('window.omw.state.state === "Joined"', 300_000, 'B gets in by itself once the world is simulated');
    await b.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()",
      90_000, 'B is looking at the game (loading screen cleared)');
    assert.equal(await st(a, 'state'), 'Joined');
    assert.equal(Number(await st(a, 'reconnectTotal') || 0), reconnectsA0, 'A was never disconnected');
    await a.waitFor('window.omw.state.simReady === "1"', 120_000, 'A is told the world is simulated again');

    // NPCs move again: both puppet the peer's actors, and its pose stream keeps arriving.
    for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${c.name} puppets the peer's actors`);
    const frames = async (c) => Number(await st(c, 'actorBatchesIn') || 0);
    const [fa, fb] = [await frames(a), await frames(b)];
    await ctx.sleep(10_000);
    const [ga, gb] = [await frames(a), await frames(b)];
    assert.ok(ga > fa && gb > fb, `actor frames must keep arriving after recovery (A ${fa}->${ga}, B ${fb}->${gb})`);
    ctx.log(`ok: refused while recovering, insider kept, both in after recovery with no restart; actor frames A ${fa}->${ga}, B ${fb}->${gb}`);
  } finally {
    clearInterval(killer);
  }
}
