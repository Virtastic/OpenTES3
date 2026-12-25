// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2115: NOBODY IS WALKED OFF A BRIDGE (OT3-1063 finding 528, OT3-2386).
//
// On the sim peer an NPC steps aside for whoever comes at it (finding 292), and nothing looked at the ground
// beside it. server/test/crowdstep.test.ts runs that function on the host: a companion on a bridge went over the
// edge in 9 of 10 runs of 12 passes. Here the same with an engine: a companion of A's stands on Ebonheart's bridge
// (s1680's, the narrowest point of the causeway) and B walks up and down past it 12 times. It must be on the
// bridge after every pass.
// RETAIL DATA + sim peer with the fix + TEST_HOOKS. Unrun at commit time.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: B, walking straight along y -100650, comes at the companion and does not get
// stuck behind it (then the pass proves nothing: the log says how far B got).
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL } from './_phase.mjs';

export const timeoutMs = 20 * 60_000;
export const CELL = '1,-13';
export const BRIDGE = { x: 10714, y: -100650, z: 1332 };
export const PASSES = 12, SIDE_U = 380, FELL_U = 150;
const WALKER = 'maline masolaude'; // s1680's
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const posOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`);

async function talk(ctx, a, rec, verb) {
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`);
  await a.waitFor('window.omw.state.uiMode === "Dialogue"', 15_000, `"${rec}" opened a Dialogue window`);
  await ctx.sleep(500);
  await a.cmd(verb);
  await a.cmd('dlg:release');
  await ctx.sleep(2_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b] = await Promise.all([ctx.launchClient('br-a', '', boot), ctx.launchClient('br-b', '', boot)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (qa, qb) => (qa[WALKER] && qb[WALKER] && !qa[WALKER].dead ? WALKER : undefined));
  assert.ok(rec, `"${WALKER}" is not to be seen in ${CELL}`);

  // The companion comes to the bridge and stands there with its leader.
  await snap(a, { ...pa[rec], x: pa[rec].x + 80 });
  await talk(ctx, a, rec, `travel:${rec}:${BRIDGE.x},${BRIDGE.y},${BRIDGE.z}`);
  await a.waitFor(`(()=>{const g=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return g&&Math.hypot(g.x-(${BRIDGE.x}),g.y-(${BRIDGE.y}))<120;})()`, 5 * 60_000, `"${rec}" came to the bridge`);
  await snap(a, { ...BRIDGE, x: BRIDGE.x - 110 });
  await talk(ctx, a, rec, `follow:${rec}`);
  const at0 = (await probeOf(a))[rec];
  ctx.log(`"${rec}" stands at ${Math.round(at0.x)},${Math.round(at0.y)},${Math.round(at0.z)}`);

  let passed = 0;
  for (let i = 0; i < PASSES; i++) {
    const now = (await probeOf(b))[rec] ?? at0;
    const from = i % 2 ? -1 : 1; // west, east
    await snap(b, { x: now.x + from * SIDE_U, y: now.y, z: BRIDGE.z });
    await ctx.sleep(1_000);
    await b.cmd(`face:${Math.round(now.x - from * 3000)},${Math.round(now.y)},${BRIDGE.z + 100}`);
    await ctx.sleep(500);
    await b.cmd('walk:0,1,4000');
    let lowest = Infinity;
    for (const until = Date.now() + 5_500; Date.now() < until; await ctx.sleep(400)) {
      const g = (await probeOf(a))[rec];
      if (g) lowest = Math.min(lowest, g.z);
    }
    const bAt = await posOf(b), g = (await probeOf(a))[rec];
    if (bAt && Math.sign(bAt.x - now.x) === -from) passed++;
    ctx.log(`pass ${i + 1}: "${rec}" at ${Math.round(g?.x)},${Math.round(g?.y)},${Math.round(g?.z)}, lowest ${Math.round(lowest)}; B at ${Math.round(bAt?.x)},${Math.round(bAt?.y)}`);
    assert.ok(g && !g.dead && lowest > at0.z - FELL_U, `pass ${i + 1}: "${rec}" went over the edge of the bridge (z ${Math.round(lowest)}, it stood at ${Math.round(at0.z)})`);
  }
  assert.ok(passed > 0, 'B never got past the companion: these passes prove nothing');
  ctx.log(`ok: "${rec}" is still on the bridge after ${PASSES} passes (${passed} went by)`);
}
