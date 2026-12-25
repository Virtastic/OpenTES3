// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s184: FARGOTH WALKS TO HIS STUMP. A playtester: "i cant get fargoth to walk his fat ass over
// to the stump". The walk is lookoutScript on active_lookout_unique (Morrowind.esm), the
// activator on top of Seyda Neen's lighthouse: with MS_Lookout at 20, the hour past 22 and the
// player within 512 u of it, it chains seven AiTravel legs (tree, wall, shore, tree, pond,
// town, his door), each one started only when Fargoth->GetAiPackageDone says the last finished.
// Every link of that chain is a multiplayer seam: the script runs on the watching player's
// client, whose Fargoth is a puppet with its AI off; the AiTravel goes out as a travel claim
// (worldstate.ts admission); the HOLDER walks him; the holder's "done" comes back as an aidone
// note so the client's poller can start the next leg (backlog 221, aisequence.cpp mDone).
//
// Asserted on A's screen, whose Fargoth is the holder's to move: he reaches the tree, then the wall, then the
// shore. Reaching the wall proves one GetAiPackageDone round trip; the shore proves two. Also measured, not
// asserted: how his walk LOOKS (the "npcs are a little jerky" report) -- per-sample speed and any step backwards.
// B is a stranger who watches nobody: the walk is A's own Fargoth's (finding 1360), and B's stays where he lives.
//
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARRIVED, LEGS as ROUTE, climb, d2, fargothFrom, probeOf } from './_lookout.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
// THE PERSONAL SKY (OT3-278, 053a05f4). The night comes from A's rest, and under the default
// [rules] restSky = "shared" only whole days of a rest offset reach the rester's clock: a rest to
// 23:00 is filed (time.personal) but A's clock slews back onto the shared sky, so A's
// lookoutScript never sees GameHour >= 22 (the "night on A" wait passed, if at all, mid-slew).
// The walk -- not the sky -- is what this scenario is about, so the world shows a rest in full.
export const serverRules = 'restSky = "personal"';

const LEGS = ROUTE.slice(0, 3);
const LEG_TIMEOUT = 120_000;

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('lookout-a', '', BOOT), ctx.launchClient('lookout-b', '', BOOT)]);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
  }
  await b.waitFor('!!JSON.parse(window.omw.state.actorProbe||"{}").fargoth', 60_000, 'B sees Fargoth');
  const f0 = (await probeOf(b)).fargoth;
  ctx.log(`Fargoth at (${Math.round(f0.x)},${Math.round(f0.y)}) puppet=${f0.puppet}`);

  await climb(ctx, a);

  // Follow him on A's screen, one sample a second; on B's he keeps to his own place.
  let strayed = 0;
  const samples = [];
  let legIdx = 0;
  const legAt = [];
  const t0 = Date.now();
  while (legIdx < LEGS.length) {
    const [name, target] = LEGS[legIdx];
    if (Date.now() - (legAt.at(-1) ?? t0) > LEG_TIMEOUT) {
      const last = samples.at(-1);
      throw new Error(`Fargoth never reached the ${name} on A: last seen (${last ? `${Math.round(last.x)},${Math.round(last.y)}` : 'never'}), `
        + `${last ? Math.round(d2(last, target)) : '?'} u off, after ${legIdx} leg(s)`);
    }
    const f = await fargothFrom(a), other = (await probeOf(b)).fargoth;
    if (other) strayed = Math.max(strayed, d2(other, f0));
    if (f) {
      samples.push({ t: Date.now(), x: f.x, y: f.y });
      if (d2(f, target) < ARRIVED) {
        legAt.push(Date.now());
        ctx.log(`ok: Fargoth at the ${name} on A after ${Math.round((Date.now() - t0) / 1000)} s`);
        legIdx++;
      }
    }
    await ctx.sleep(1_000);
  }

  // How the walk looked: speed between samples, and steps that went back on themselves.
  let back = 0, maxSpeed = 0;
  const speeds = [];
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i], p = samples[i - 1];
    const v = Math.hypot(s.x - p.x, s.y - p.y) / ((s.t - p.t) / 1000);
    speeds.push(v); maxSpeed = Math.max(maxSpeed, v);
    if (i > 1) {
      const q = samples[i - 2];
      const dot = (s.x - p.x) * (p.x - q.x) + (s.y - p.y) * (p.y - q.y);
      if (dot < 0 && Math.hypot(s.x - p.x, s.y - p.y) > 20) back++;
    }
  }
  speeds.sort((x, y) => x - y);
  ctx.log(`walk on A: ${samples.length} samples, median ${Math.round(speeds[speeds.length >> 1] || 0)} u/s, max ${Math.round(maxSpeed)} u/s, ${back} reversal(s) > 20 u`);
  // He wanders 512 u around his door (his own AiWander); the tree is 3600 u away.
  ctx.log(`B's Fargoth: at most ${Math.round(strayed)} u from where B first saw him`);
  assert.ok(strayed < 1500, `the Fargoth of B, who watches nobody, stays at home (${Math.round(strayed)} u from where B first saw him)`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error on A (the client running lookoutScript)');
  ctx.log('ok: lookoutScript walked Fargoth tree -> wall -> shore, two GetAiPackageDone round trips');
}
