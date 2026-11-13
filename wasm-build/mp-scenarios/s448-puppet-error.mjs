// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s448 (OT3-499): HOW FAR IS A PUPPET FROM ITS OWNER. Two clients in one peer-held cell. A (the
// owner) stands, walks, runs, sneaks and jumps; every 100 ms the scenario reads A's own pose and
// posture flags and B's puppet of A (the 10 Hz test mirrors: omw.state.pose / selfFlags on A,
// omw.state.puppets on B) in the same instant. Per phase it reports
//   dist p50 / p95    units between owner and puppet at the same instant (what a viewer sees)
//   lag ms            the delay at which the puppet best matches the owner's past path (0..1500 ms)
//   residual p50      the distance left at that lag (interpolation error, not delay)
//   flag mismatch %   share of samples where the puppet's posture flags (run, sneak, weapon) differ
//                     from the owner's, lag allowed: the animation error
//   jumps sent / seen
// Link shapes (a scenario run each): MEASURE_RTT_MS=150 and MEASURE_LOSS_PCT=2 set the world's
// OMWMP_NET_DELAY_MS and the stall that models TCP loss (net/netdelay.ts; _measure.mjs linkEnv).
// The result is wasm-build/harness-out/measure-puppet-<rtt>ms-<loss>pct.json; `pass` is judged
// against THRESHOLDS below (provisional: the first real run on the bake sets the baseline, then
// they are tightened to its numbers plus headroom; MEASURE_P95_MAX / MEASURE_LAG_MAX override).
// NOT COVERED: levitation and combat (no scripted drive that moves a body in those modes yet); the
// server's own netdelay is symmetric, so the lag figure includes the owner's send delay.
//
//   MEASURE_ON=1 [MEASURE_RTT_MS=150] [MEASURE_LOSS_PCT=2] SCENARIOS="s448" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { linkEnv, measuring, num, quantile, writeResult } from './_measure.mjs';

const RTT = num('MEASURE_RTT_MS', 0);
const LOSS = num('MEASURE_LOSS_PCT', 0);
export const serverEnv = linkEnv(RTT, LOSS);
export const timeoutMs = 1_800_000;

// Distance p95 (units) and lag (ms) a puppet may show, by link: clean, 150 ms RTT, 150 ms RTT + loss.
const THRESHOLDS = LOSS > 0 ? { p95: 480, lag: 1000 } : RTT > 0 ? { p95: 320, lag: 700 } : { p95: 160, lag: 400 };
const P95_MAX = num('MEASURE_P95_MAX', THRESHOLDS.p95);
const LAG_MAX = num('MEASURE_LAG_MAX', THRESHOLDS.lag);
const FLAG_MISMATCH_MAX = num('MEASURE_FLAG_MISMATCH_MAX', 20);
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SAMPLE_MS = 100;
const PHASES = [
  { name: 'stand', ms: 6000 },
  { name: 'walk', ms: 8000, cmd: 'walk:0,1,8000' },
  { name: 'run', ms: 8000, cmd: 'walk:0,-1,8000:run' },
  { name: 'sneak', ms: 6000, cmd: 'walk:0,1,6000:sneak' },
  { name: 'jump', ms: 8000, jumps: 4 },
];
const MASK = 1 | 2 | 16 | 32; // run, sneak, weapon, spell

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

/** The lag (ms, 0..1500) at which the puppet's path best matches the owner's, and the residual
 *  median distance at it. Samples are at SAMPLE_MS, so the owner's past is an index shift. */
export function bestLag(owner, puppet) {
  let best = { lagMs: 0, residual: Infinity };
  for (let k = 0; k <= 15; k++) {
    const ds = [];
    for (let i = k; i < puppet.length; i++) ds.push(dist(puppet[i], owner[i - k]));
    const r = quantile(ds, 0.5);
    if (r < best.residual) best = { lagMs: k * SAMPLE_MS, residual: r };
  }
  return best;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('own-a', '', BOOT), ctx.launchClient('own-b', '', BOOT)]);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
  const idA = String(await a.eval('window.omw.state.playerId'));
  const rowOf = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${rowOf}.x !== undefined`, 120_000, 'B has a puppet of A');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 60_000, 'the cell is peer-held');
  ctx.log(`link: RTT ${RTT} ms, loss ${LOSS} % (${JSON.stringify(serverEnv)})`);

  const phases = [];
  for (const ph of PHASES) {
    const owner = [];
    const puppet = [];
    const ownerFlags = [];
    const puppetFlags = [];
    const jumps0 = Number(await b.eval(`Number(${rowOf}.jumps||0)`));
    if (ph.cmd) await a.cmd(ph.cmd);
    const t0 = Date.now();
    let sent = 0;
    while (Date.now() - t0 < ph.ms) {
      if (ph.jumps && sent < ph.jumps && Date.now() - t0 > 1000 + sent * 1500) { await a.cmd('jump'); sent++; }
      const [pa, fa, rb] = await Promise.all([
        a.eval('window.omw.state.pose||"null"'), a.eval('Number(window.omw.state.selfFlags||0)'), b.eval(`JSON.stringify(${rowOf})`),
      ]);
      const o = JSON.parse(pa);
      const p = JSON.parse(rb);
      if (o && p.x !== undefined) { owner.push(o); puppet.push(p); ownerFlags.push(fa & MASK); puppetFlags.push(Number(p.flags || 0) & MASK); }
      await ctx.sleep(SAMPLE_MS);
    }
    const seen = Number(await b.eval(`Number(${rowOf}.jumps||0)`)) - jumps0;
    const ds = puppet.map((p, i) => dist(p, owner[i]));
    const { lagMs, residual } = bestLag(owner, puppet);
    const k = lagMs / SAMPLE_MS;
    let mism = 0;
    for (let i = k; i < puppetFlags.length; i++) if (puppetFlags[i] !== ownerFlags[i - k]) mism++;
    const flagMismatchPct = puppetFlags.length > k ? (100 * mism) / (puppetFlags.length - k) : NaN;
    phases.push({ phase: ph.name, samples: ds.length, distP50: quantile(ds, 0.5), distP95: quantile(ds, 0.95), distMax: Math.max(...ds),
      lagMs, residualP50: residual, flagMismatchPct, jumpsSent: sent, jumpsSeen: seen });
    ctx.log(`${ph.name}: dist p50 ${quantile(ds, 0.5).toFixed(0)} p95 ${quantile(ds, 0.95).toFixed(0)} u, lag ${lagMs} ms (residual ${residual.toFixed(0)} u), flags off ${flagMismatchPct.toFixed(0)} %, jumps ${seen}/${sent}`);
    await ctx.sleep(1500);
  }

  const failures = [];
  for (const p of phases) {
    if (!(p.samples >= 20)) failures.push(`${p.phase}: only ${p.samples} samples`);
    if (!(p.distP95 <= P95_MAX)) failures.push(`${p.phase}: dist p95 ${p.distP95.toFixed(0)} > ${P95_MAX} u`);
    if (p.phase !== 'stand' && !(p.lagMs <= LAG_MAX)) failures.push(`${p.phase}: lag ${p.lagMs} > ${LAG_MAX} ms`);
    if (!(p.flagMismatchPct <= FLAG_MISMATCH_MAX)) failures.push(`${p.phase}: posture flags differ in ${p.flagMismatchPct.toFixed(0)} % of samples (max ${FLAG_MISMATCH_MAX})`);
    if (p.jumpsSeen < p.jumpsSent) failures.push(`${p.phase}: ${p.jumpsSent} jumps sent, ${p.jumpsSeen} seen`);
  }
  const pass = failures.length === 0;
  const file = writeResult(`measure-puppet-${RTT}ms-${LOSS}pct`, { measure: 'puppet-error', ticket: 'OT3-499', rttMs: RTT, lossPct: LOSS,
    thresholds: { distP95Max: P95_MAX, lagMsMax: LAG_MAX, flagMismatchPctMax: FLAG_MISMATCH_MAX }, phases, pass, failures });
  ctx.log(`RESULT: ${pass ? 'PASS' : 'FAIL'} -> ${file}${pass ? '' : `: ${failures.join('; ')}`}`);
  assert.ok(pass, failures.join('; '));
}
