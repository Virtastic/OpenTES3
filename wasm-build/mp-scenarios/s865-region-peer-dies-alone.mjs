// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s865 (OT3-205): ONE REGION'S PEER DIES; THE OTHER REGION NEVER NOTICES. Two hand-cut regions
// ([[simPeer.regions]], OT3-77), each with its own real headless peer: "south" (Seyda Neen and
// the Bitter Coast, grid y <= -6) and "north" (y >= -5). A stays in Seyda Neen (-2,-9: its 3x3
// ring is all south); B goes to -3,-4 (its ring is all north). The south peer is then killed like
// a crash (KILL, the engine ignores TERM) and kept dead (killed again whenever the supervisor
// brings it back) while the checks run:
//   - A is told its world is unsimulated (SimReady 0) and stays in (regionOutageAction = keep);
//   - B is NEVER told so (simReady stays 1 on every sample), keeps the same holder, and the
//     north peer's actor frames keep reaching B the whole time: no actor freeze for B;
//   - once the south peer is let back, A's region is simulated again (SimReady 1, actor frames)
//     with no server restart and no player action.
// regions.test.ts proves the per-region SimReady on the wire with one stand-in peer; this is the
// same thing with two real engines, which is the acceptance OT3-205 asks for.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const managedPeer = true;
// Two cold retail peers start one at a time (core/simpeer.ts), then an outage and a restart.
export const timeoutMs = 35 * 60_000;
// maxPeers 0: the harness caps a managed world at one peer; two regions need two. warmSpare off:
// a spare would be promoted into the dead region at once and the outage would not be observable
// (and a third retail engine on the lane costs ~1 GB for nothing here). The outage timers keep A
// in and the world up for the whole scenario.
// peerCrashQuarantine off (OT3-861): the kills here are the scenario's own, not a crash an input
// caused, and A is the only human in the south region, so A is in flight at every kill that lands
// after the restarted peer said hello. The supervisor's restart is ~2 s on a warm lane, the killer
// polls every 2 s, and on 2026-11-20 (sweep of 58414dd9) the second kill landed 170 ms after the
// restarted peer's hello, with A's frames already forwarded: peer.crash_implicated strikes 2 ->
// peer.quarantine -> A KICKED ('Failed' !== 'Joined'), i.e. OT3-278 doing its job against a
// scripted outage. Whether a kill hits before or after hello is a race, so the check is off here;
// peerquarantine.test.ts covers the quarantine itself. Since OT3-862 a SIGKILL strikes nobody (only a
// fault exit does); the rule stays off as belt and braces.
export const serverRules = `
[limits]
peerCrashQuarantine = false
[simPeer]
maxPeers = 0
warmSpare = false
regions = [ { id = "south", rects = [[-60, -60, 60, -6]] }, { id = "north", rects = [[-60, -5, 60, 60]] } ]
regionOutageAction = "keep"
refuseJoinsAfterSec = 1800
outageGraceSec = 1800
exitAfterUnsimulatedSec = 0
restartBackoffMs = 5000
recoverRetryMinSec = 10
recoverRetryMaxSec = 20
alertAfterRecoveringSec = 0
`;

const BOOT = { retail: true, joinTimeoutMs: 600_000 };
const NORTH_SPOT = '-20480,-28672,1200'; // the middle of -3,-4 (s850's measured hop)
const st = async (c, key) => String(await c.eval(`String((window.omw && window.omw.state && window.omw.state.${key}) || "")`));
const holderOf = (c) => st(c, 'authorityHolder');
const frames = async (c) => Number(await st(c, 'actorBatchesIn') || 0);

async function waitUntil(ctx, what, pred, ms) {
  const by = Date.now() + ms;
  while (Date.now() < by) {
    if (await pred()) return;
    await ctx.sleep(1_000);
  }
  throw new Error(`timed out: ${what}`);
}

// The running engines that log in as `name` (server.ts names a region's peer simpeer-<region>:
// core/simpeer.ts peerAccountName, OPENMW_MP_NAME in its environment).
function peerPids(name) {
  let pids = [];
  try { pids = execSync('pgrep -x openmw || true', { encoding: 'utf8' }).split(/\s+/).filter(Boolean); } catch { return []; }
  return pids.filter((pid) => {
    try { return readFileSync(`/proc/${pid}/environ`, 'latin1').split('\0').includes(`OPENMW_MP_NAME=${name}`); } catch { return false; }
  });
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('window.omw.state.state === "Joined"', 120_000, `${c.name} joined`);
  await b.cmd('snapto:' + NORTH_SPOT);
  await b.waitFor('String(window.omw.state.cell||"") === "-3,-4"', 60_000, 'B stands in -3,-4 (north)');

  // Each region gets its own peer: both cells simulated, by two different holders.
  for (const c of [a, b]) {
    await waitUntil(ctx, `${c.name}'s cell never got a holder`, async () => { const h = await holderOf(c); return h !== '' && h !== 'none'; }, 480_000);
    await c.waitFor('window.omw.state.simReady === "1"', 120_000, `${c.name} is told its world is simulated`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name} puppets its region's actors`);
  }
  const [ha, hb] = [await holderOf(a), await holderOf(b)];
  assert.notEqual(ha, hb, `A (south) and B (north) must be simulated by two peers, both held by ${ha}`);
  assert.equal(peerPids('simpeer-south').length, 1, 'one south peer process');
  assert.equal(peerPids('simpeer-north').length, 1, 'one north peer process');
  ctx.log(`two peers: south holder=${ha} (A), north holder=${hb} (B)`);
  const reconnectsA0 = Number(await st(a, 'reconnectTotal') || 0);
  const reconnectsB0 = Number(await st(b, 'reconnectTotal') || 0);

  // KILL THE SOUTH PEER, like a crash, and keep it dead. The north one is never touched.
  let kills = 0;
  const kill = () => {
    for (const pid of peerPids('simpeer-south')) {
      try { process.kill(Number(pid), 'SIGKILL'); kills++; } catch (e) { ctx.log(`kill ${pid} failed: ${e.message}`); }
    }
  };
  const northPid = peerPids('simpeer-north')[0];
  kill();
  const killer = setInterval(kill, 2_000);
  try {
    await a.waitFor('window.omw.state.simReady === "0"', 120_000, 'A is told its region is unsimulated (SimReady 0)');
    ctx.log(`south peer killed (${kills} kill(s)); A sees SimReady 0`);

    // 30 s of outage, sampled every second: B's world stays simulated and its actors keep moving.
    const fb0 = await frames(b);
    let samples = 0, bNotReady = 0, bHolderMoved = 0, lastFb = fb0, stalls = 0;
    for (const end = Date.now() + 30_000; Date.now() < end; samples++) {
      await ctx.sleep(1_000);
      if ((await st(b, 'simReady')) !== '1') bNotReady++;
      if ((await holderOf(b)) !== hb) bHolderMoved++;
      if (samples % 5 === 4) { const f = await frames(b); if (f <= lastFb) stalls++; lastFb = f; }
    }
    const fb1 = await frames(b);
    ctx.log(`outage: ${samples} samples, B simReady!=1 ${bNotReady}x, holder moved ${bHolderMoved}x, actor frames ${fb0}->${fb1}, 5 s windows with no frame ${stalls}`);
    assert.equal(bNotReady, 0, 'B (north) must never be told its world is unsimulated while only the south peer is down');
    assert.equal(bHolderMoved, 0, "B's cell must keep its north holder");
    assert.ok(fb1 > fb0, `the north peer's actor frames must keep reaching B (${fb0} -> ${fb1})`);
    assert.equal(stalls, 0, 'no 5 s window without an actor frame for B: no actor freeze');
    assert.deepEqual(peerPids('simpeer-north'), [northPid], 'the north peer was never restarted');
    assert.equal(await st(a, 'state'), 'Joined', 'A stays in during its region outage (regionOutageAction = keep)');
    assert.equal(await st(b, 'state'), 'Joined');
    assert.equal(Number(await st(b, 'reconnectTotal') || 0), reconnectsB0, 'B was never disconnected');

    // LET IT BACK: the supervisor's own restart; nobody touches a client.
    clearInterval(killer);
    ctx.log(`south peer allowed back after ${kills} kill(s)`);
    await a.waitFor('window.omw.state.simReady === "1"', 480_000, "A's region is simulated again");
    await waitUntil(ctx, 'A never got a holder again', async () => { const h = await holderOf(a); return h !== '' && h !== 'none' && h !== hb; }, 300_000);
    const fa0 = await frames(a);
    await ctx.sleep(10_000);
    const fa1 = await frames(a);
    assert.ok(fa1 > fa0, `actor frames must reach A again after recovery (${fa0} -> ${fa1})`);
    assert.equal(Number(await st(a, 'reconnectTotal') || 0), reconnectsA0, 'A was never disconnected');
    assert.deepEqual(peerPids('simpeer-north'), [northPid], 'the north peer is still the same process');
    ctx.log(`ok: south peer down ${kills} kill(s), north region untouched (B frames ${fb0}->${fb1}), south back (A holder ${await holderOf(a)}, frames ${fa0}->${fa1})`);
  } finally {
    clearInterval(killer);
  }
}
